"use client";
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getEffectiveProductPrice, roundToTwo } from '@/lib/utils';
import { event as trackGAEvent } from '@/lib/analytics';

const CartContext = createContext({
  cart: [],
  saved: [],
  addToCart: () => {},
  addMultipleToCart: () => {},
  removeFromCart: () => {},
  updateQuantity: () => {},
  clearCart: () => {},
  toggleSave: () => {},
  isProductSaved: () => false,
  cartTotal: 0,
  originalCartTotal: 0,
  cartCount: 0,
  productCount: 0,
  isAuthenticated: false,
  isLoading: true
});

export function CartProvider({ children }) {
  const [cart, setCart] = useState([]);
  const [saved, setSaved] = useState([]);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const cartRef = useRef([]);
  const savedRef = useRef([]);
  const pendingCartMutationsRef = useRef(0);
  const queryClient = useQueryClient();
  const pathname = usePathname();

  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => {
    savedRef.current = saved;
  }, [saved]);

  // Check Auth & Revalidate Session
  useEffect(() => {
    const checkAuth = async () => {
      const hasLoggedCookie = document.cookie
        .split(';')
        .some((item) => item.trim().startsWith('ssd_wholesale_logged=true'));

      if (hasLoggedCookie) {
        try {
          const res = await fetch('/api/user/profile');
          if (res.ok) {
            const data = await res.json();
            if (data.success) {
              setIsAuthenticated(true);
              localStorage.setItem('ssd_user', JSON.stringify(data.user));
            }
          } else if (res.status === 401) {
            setIsAuthenticated(false);
            document.cookie = "ssd_wholesale_logged=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;";
            localStorage.removeItem('ssd_user');
          }
        } catch (err) {
          setIsAuthenticated(true);
        }
      } else {
        setIsAuthenticated(false);
        localStorage.removeItem('ssd_user');
      }
    };

    checkAuth();
  }, [pathname]);

  // Initial local storage load (scheduled asynchronously to avoid cascading effect renders)
  useEffect(() => {
    const timer = setTimeout(() => {
      const savedCart = localStorage.getItem('ssd_cart');
      const savedWishlist = localStorage.getItem('ssd_saved');
      if (savedCart) {
        try {
          const parsed = JSON.parse(savedCart);
          if (Array.isArray(parsed)) {
            cartRef.current = parsed;
            setCart(parsed);
          }
        } catch (e) {}
      }
      if (savedWishlist) {
        try {
          const parsed = JSON.parse(savedWishlist);
          if (Array.isArray(parsed)) {
            savedRef.current = parsed;
            setSaved(parsed);
          }
        } catch (e) {}
      }
      setIsReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Server Queries
  const { data: serverSaved } = useQuery({
    queryKey: ['user-saved'],
    queryFn: async () => {
      const res = await fetch('/api/user/saved');
      const data = await res.json();
      return data.success ? data.saved : [];
    },
    enabled: isAuthenticated,
  });

  const { data: serverCart, isFetching: isFetchingCart } = useQuery({
    queryKey: ['user-cart'],
    queryFn: async () => {
      const res = await fetch('/api/user/cart');
      const data = await res.json();
      return data.success ? data.cart : [];
    },
    enabled: isAuthenticated,
  });

  // Sync server data to local state when idle (prevents stale responses overwriting rapid edits)
  useEffect(() => {
    if (!isAuthenticated || !serverSaved) return;
    const timer = setTimeout(() => {
      savedRef.current = serverSaved;
      setSaved(serverSaved);
    }, 0);
    return () => clearTimeout(timer);
  }, [serverSaved, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !serverCart || pendingCartMutationsRef.current > 0) return;
    const timer = setTimeout(() => {
      if (pendingCartMutationsRef.current === 0) {
        cartRef.current = serverCart;
        setCart(serverCart);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [serverCart, isAuthenticated]);

  // Handle local storage persistence
  useEffect(() => {
    if (isReady) {
      localStorage.setItem('ssd_cart', JSON.stringify(cart));
      localStorage.setItem('ssd_saved', JSON.stringify(saved));
    }
  }, [cart, saved, isReady]);

  // Mutations
  const cartMutation = useMutation({
    mutationFn: async (payload) => {
      if (!isAuthenticated) return null;
      const res = await fetch('/api/user/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        throw new Error('Failed to sync cart');
      }
      return res.json();
    },
    onMutate: () => {
      pendingCartMutationsRef.current += 1;
    },
    onSettled: () => {
      pendingCartMutationsRef.current = Math.max(0, pendingCartMutationsRef.current - 1);
      if (pendingCartMutationsRef.current === 0) {
        queryClient.invalidateQueries({ queryKey: ['user-cart'] });
      }
    }
  });

  const savedMutation = useMutation({
    mutationFn: async ({ productId, variantName }) => {
      if (!isAuthenticated) return null;
      return fetch('/api/user/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId, variantName })
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-saved'] });
    }
  });

  const commitCart = React.useCallback((nextCart) => {
    cartRef.current = nextCart;
    setCart(nextCart);
  }, []);

  const addToCart = React.useCallback((product, quantity = 1, variantName = null, variantPrice = null, originalPrice = null) => {
    const normalizedVariant = variantName || null;
    const currentCart = cartRef.current;
    const existing = currentCart.find(
      (item) => item.id === product.id && (item.variantName || null) === normalizedVariant
    );
    const finalQty = existing ? existing.quantity + quantity : quantity;

    const computed = getEffectiveProductPrice(product, normalizedVariant);
    const priceToUse = roundToTwo(variantPrice ?? computed.price ?? 0);
    const oldPrice = roundToTwo(originalPrice ?? computed.originalPrice ?? priceToUse);

    let nextCart;
    if (finalQty <= 0) {
      nextCart = currentCart.filter(
        (item) => !(item.id === product.id && (item.variantName || null) === normalizedVariant)
      );
    } else if (existing) {
      nextCart = currentCart.map((item) =>
        item.id === product.id && (item.variantName || null) === normalizedVariant
          ? { ...item, ...product, quantity: finalQty, price: priceToUse, originalPrice: oldPrice, variantName: normalizedVariant }
          : item
      );
    } else {
      nextCart = [
        ...currentCart,
        { ...product, quantity: finalQty, price: priceToUse, originalPrice: oldPrice, variantName: normalizedVariant }
      ];
    }

    commitCart(nextCart);

    if (isAuthenticated) {
      cartMutation.mutate({
        productId: product.id,
        quantity: Math.max(0, finalQty),
        variantName: normalizedVariant,
        price: priceToUse,
        originalPrice: oldPrice
      });
    }

    if (quantity > 0) {
      trackGAEvent("add_to_cart", {
        currency: "INR",
        value: roundToTwo(priceToUse * quantity),
        items: [{
          item_id: product.id,
          item_name: product.name,
          price: priceToUse,
          quantity: quantity,
          item_category: product.category || "Unknown",
          item_variant: normalizedVariant || "Default"
        }]
      });
    }
  }, [isAuthenticated, cartMutation, commitCart]);

  const addMultipleToCart = React.useCallback((items) => {
    const nextCart = [...cartRef.current];
    const bulkPayload = [];

    items.forEach(({ product, quantity, variantName, variantPrice, originalPrice }) => {
      const normalizedVariant = variantName || null;
      const computed = getEffectiveProductPrice(product, normalizedVariant);
      const priceToUse = roundToTwo(variantPrice ?? computed.price ?? 0);
      const oldPrice = roundToTwo(originalPrice ?? computed.originalPrice ?? priceToUse);
      const existingIdx = nextCart.findIndex(
        (item) => item.id === product.id && (item.variantName || null) === normalizedVariant
      );
      if (existingIdx > -1) {
        nextCart[existingIdx] = {
          ...nextCart[existingIdx],
          quantity: nextCart[existingIdx].quantity + quantity,
          price: priceToUse,
          originalPrice: oldPrice
        };
      } else if (quantity > 0) {
        nextCart.push({
          ...product,
          quantity,
          price: priceToUse,
          originalPrice: oldPrice,
          variantName: normalizedVariant
        });
      }
      if (quantity > 0) {
        bulkPayload.push({
          productId: product.id,
          quantity,
          variantName: normalizedVariant,
          price: priceToUse,
          originalPrice: oldPrice
        });
      }
    });

    commitCart(nextCart);

    if (isAuthenticated && bulkPayload.length > 0) {
      cartMutation.mutate({ action: "BULK_ADD", items: bulkPayload });
    }

    const gaItems = items
      .filter((item) => item.quantity > 0)
      .map((item) => {
        const computed = getEffectiveProductPrice(item.product, item.variantName || null);
        const priceToUse = roundToTwo(item.variantPrice ?? computed.price ?? 0);
        return {
          item_id: item.product.id,
          item_name: item.product.name,
          price: priceToUse,
          quantity: item.quantity,
          item_category: item.product.category || "Unknown",
          item_variant: item.variantName || "Default"
        };
      });

    if (gaItems.length > 0) {
      const totalVal = roundToTwo(gaItems.reduce((acc, item) => acc + item.price * item.quantity, 0));
      trackGAEvent("add_to_cart", {
        currency: "INR",
        value: totalVal,
        items: gaItems
      });
    }
  }, [isAuthenticated, cartMutation, commitCart]);

  const removeFromCart = React.useCallback((id, variantName = null) => {
    const normalizedVariant = variantName || null;
    const nextCart = cartRef.current.filter(
      (item) => !(item.id === id && (item.variantName || null) === normalizedVariant)
    );
    commitCart(nextCart);
    if (isAuthenticated) {
      cartMutation.mutate({
        productId: id,
        quantity: 0,
        variantName: normalizedVariant,
        price: 0,
        originalPrice: 0
      });
    }
  }, [isAuthenticated, cartMutation, commitCart]);

  const updateQuantity = React.useCallback((id, variantName, quantity) => {
    const normalizedVariant = variantName || null;
    if (quantity < 1) return removeFromCart(id, normalizedVariant);

    const currentCart = cartRef.current;
    const existingItem = currentCart.find(
      (item) => item.id === id && (item.variantName || null) === normalizedVariant
    );
    if (!existingItem) return;

    const itemPrice = roundToTwo(existingItem.price ?? 0);
    const itemOriginalPrice = roundToTwo(existingItem.originalPrice ?? itemPrice);

    const nextCart = currentCart.map((item) =>
      item.id === id && (item.variantName || null) === normalizedVariant
        ? { ...item, quantity }
        : item
    );
    commitCart(nextCart);

    if (isAuthenticated) {
      cartMutation.mutate({
        productId: id,
        quantity,
        variantName: normalizedVariant,
        price: itemPrice,
        originalPrice: itemOriginalPrice
      });
    }
  }, [isAuthenticated, cartMutation, removeFromCart, commitCart]);

  const clearCart = React.useCallback(() => {
    commitCart([]);
    if (isAuthenticated) {
      cartMutation.mutate({
        productId: null,
        quantity: 0,
        variantName: null,
        price: 0,
        originalPrice: 0,
        action: "CLEAR_CART"
      });
    }
  }, [isAuthenticated, cartMutation, commitCart]);

  const toggleSave = React.useCallback((product, variantName = null) => {
    const vName = variantName || product.variantName || null;
    const currentSaved = savedRef.current;
    const isSaved = currentSaved.some((item) => item.id === product.id && (item.variantName || null) === vName);
    const nextSaved = isSaved
      ? currentSaved.filter((item) => !(item.id === product.id && (item.variantName || null) === vName))
      : [{ ...product, variantName: vName }, ...currentSaved];

    savedRef.current = nextSaved;
    setSaved(nextSaved);

    if (isAuthenticated) {
      savedMutation.mutate({ productId: product.id, variantName: vName });
    }
  }, [isAuthenticated, savedMutation]);

  const isProductSaved = React.useCallback(
    (id, variantName = null) =>
      saved.some((item) => item.id === id && (variantName ? item.variantName === variantName : true)),
    [saved]
  );

  const cartTotal = React.useMemo(
    () => roundToTwo(cart.reduce((sum, item) => sum + (Number(item.price) || 0) * item.quantity, 0)),
    [cart]
  );
  const originalCartTotal = React.useMemo(
    () => roundToTwo(cart.reduce((sum, item) => sum + (Number(item.originalPrice ?? item.price) || 0) * item.quantity, 0)),
    [cart]
  );
  const cartCount = React.useMemo(() => cart.reduce((sum, item) => sum + item.quantity, 0), [cart]);
  const productCount = React.useMemo(() => new Set(cart.map((item) => item.id)).size, [cart]);

  const value = React.useMemo(() => ({
    cart, addToCart, addMultipleToCart, removeFromCart, updateQuantity, clearCart, cartTotal, originalCartTotal, cartCount, productCount,
    saved, toggleSave, isProductSaved, isAuthenticated, isLoading: !isReady || (isAuthenticated && !serverCart && isFetchingCart)
  }), [
    cart, addToCart, addMultipleToCart, removeFromCart, updateQuantity, clearCart, cartTotal, originalCartTotal, cartCount, productCount,
    saved, toggleSave, isProductSaved, isAuthenticated, isReady, serverCart, isFetchingCart
  ]);

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);
