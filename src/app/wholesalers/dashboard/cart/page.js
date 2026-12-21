"use client";
import React, { useState, useEffect, useMemo } from 'react';
import { Icon } from '@iconify/react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import { useCart } from '@/context/CartContext';
import { getEffectiveProductPrice, roundToTwo } from '@/lib/utils';
import toast from 'react-hot-toast';
import { useAnalytics } from '@/hooks/useAnalytics';
import SmartImage from '@/components/SmartImage';

export default function CartPage() {
  const {
    cart = [],
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    cartTotal,
    originalCartTotal,
    isLoading
  } = useCart();
  const { trackCheckoutInitiated } = useAnalytics();
  const router = useRouter();
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [draftInputs, setDraftInputs] = useState({});
  const [isSuccess, setIsSuccess] = useState(false);
  const [lastOrderDetails, setLastOrderDetails] = useState(null);
  const [successTotals, setSuccessTotals] = useState({ total: 0, originalTotal: 0 });

  const groupedItems = useMemo(() => {
    const grouped = cart.reduce((acc, item) => {
      if (!acc[item.id]) {
        acc[item.id] = {
          id: item.id,
          productId: item.productId || null,
          name: item.name,
          category: typeof item.category === 'string' ? item.category : item.category?.name || '',
          image: item.image || (item.images && item.images[0]) || '/images/hero.webp',
          images: item.images || [],
          unit: item.unit || "PIECE",
          price: item.originalPrice || item.price,
          offerPrice: item.offerPrice ?? null,
          discountPercent: item.discountPercent ?? 0,
          isOfferProduct: Boolean(item.isOfferProduct),
          variants: Array.isArray(item.variants) ? item.variants : [],
          variantsInCart: [],
          allAvailableVariants: Array.isArray(item.variants) ? item.variants : [],
          totalQtyInCart: 0,
          totalPrice: 0,
          originalTotalPrice: 0,
        };
      }
      acc[item.id].variantsInCart.push(item);
      acc[item.id].totalQtyInCart += item.quantity;
      acc[item.id].totalPrice = roundToTwo(acc[item.id].totalPrice + (item.price * item.quantity));
      acc[item.id].originalTotalPrice = roundToTwo(acc[item.id].originalTotalPrice + ((item.originalPrice || item.price) * item.quantity));
      return acc;
    }, {});

    return Object.values(grouped);
  }, [cart]);

  // Helper to format quantity based on unit
  const formatQty = (qty, unit) => {
    if (unit?.toUpperCase() === "DOZEN") {
      const dozens = Math.floor(qty / 12);
      const remaining = qty % 12;
      if (remaining === 0) return `${dozens} Dozen`;
      if (dozens === 0) return `${remaining} Pcs`;
      return `${dozens} Doz, ${remaining} Pcs`;
    }
    return `${qty} Piece`;
  };

  // Summarized total quantity across cart without fractional dozens
  const summaryQuantityText = useMemo(() => {
    let totalDozens = 0;
    let totalPieces = 0;
    groupedItems.forEach((p) => {
      if (p.unit?.toUpperCase() === "DOZEN") {
        totalDozens += Math.floor(p.totalQtyInCart / 12);
        totalPieces += p.totalQtyInCart % 12;
      } else {
        totalPieces += p.totalQtyInCart;
      }
    });
    const parts = [];
    if (totalDozens > 0) parts.push(`${totalDozens} Doz`);
    if (totalPieces > 0) parts.push(`${totalPieces} Pcs`);
    return parts.join(', ') || '0 Pcs';
  }, [groupedItems]);

  const checkoutMutation = useMutation({
    mutationFn: async (payload) => {
      const res = await fetch("/api/user/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      return res.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        const finalTotal = roundToTwo(data.order?.totalAmount ?? cartTotal);
        const finalOriginal = roundToTwo(data.order?.originalTotal ?? originalCartTotal);
        setSuccessTotals({ total: finalTotal, originalTotal: finalOriginal });
        setLastOrderDetails(data.order);
        setIsSuccess(true);

        // TRIGGER WHATSAPP MESSAGE
        const phone = "917383699199";
        const itemsList = cart.map((item) => {
          const isDozen = item.unit?.toUpperCase() === "DOZEN";
          const lineTotal = roundToTwo(item.price * item.quantity);
          const qtyLabel = isDozen
            ? `${formatQty(item.quantity, item.unit)} (${item.quantity} Pcs)`
            : `${item.quantity} Pcs`;
          return `- *[${item.productId || 'N/A'}]* ${item.name}${item.variantName ? ' (' + item.variantName + ')' : ''}: ${qtyLabel} x ₹${item.price.toLocaleString()}/pc = ₹${lineTotal.toLocaleString()}`;
        }).join('\n');
        const text = `Hi, *Shree Shyam Darshan Team*\n\nNew Wholesale Order Placed!\n*Order ID:* #${data.order.orderNumber}\n*Total Value:* ₹${finalTotal.toLocaleString()}\n\n*Product List:*\n${itemsList}\n\n*Wholesaler Details:* ${data.order.wholesaler?.name || 'Authorized Wholesaler'}\n------------------\nPlease authorize and prepare this inventory for dispatch.`;
        const whatsappUrl = `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
        window.open(whatsappUrl, "_blank");

        clearCart();
        toast.success("Order Registered Successfully!");
      } else {
        toast.error(data.error || "Failed to place order");
      }
    },
    onError: () => {
      toast.error("Connection failed. Please try again.");
    }
  });

  useEffect(() => {
    const isLogged = document.cookie.split(';').some(c => c.trim().startsWith('ssd_wholesale_logged=true'));
    if (!isLogged && !localStorage.getItem('ssd_user')) {
      router.push('/login?callbackUrl=/wholesalers/dashboard/cart');
    }
  }, [router]);

  const handleCheckout = () => {
    if (cart.length === 0) return;
    trackCheckoutInitiated(cart, cartTotal);
    checkoutMutation.mutate({
      items: cart.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        variantName: item.variantName || null,
      })),
    });
  };

  const buildProductPayload = (liveProduct) => ({
    id: liveProduct.id,
    productId: liveProduct.productId,
    name: liveProduct.name,
    category: liveProduct.category,
    image: liveProduct.image,
    images: liveProduct.images,
    unit: liveProduct.unit,
    price: liveProduct.price,
    offerPrice: liveProduct.offerPrice,
    discountPercent: liveProduct.discountPercent,
    isOfferProduct: liveProduct.isOfferProduct,
    variants: liveProduct.variants,
  });

  const isProcessing = checkoutMutation.isPending;

  if (isSuccess) {
    return (
      <div className="min-h-screen bg-[#fcfbf7] flex items-center justify-center p-4 pt-24 sm:pt-32">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-white max-w-md w-full rounded-[40px] sm:rounded-[48px] p-8 sm:p-12 text-center shadow-[0_20px_60px_rgba(0,0,0,0.08)] border border-brand-primary/5 relative overflow-hidden my-8"
        >
          <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-emerald-400 to-teal-400" />

          <div className="w-20 h-20 sm:w-24 sm:h-24 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-6 sm:mb-8">
            <Icon icon="solar:check-circle-bold" className="w-10 h-10 sm:w-12 sm:h-12 text-emerald-500" />
          </div>

          <h1 className="text-2xl sm:text-3xl font-serif font-bold text-brand-primary mb-3">Order Placed Successfully</h1>
          <p className="text-sm text-brand-primary/60 mb-8 px-2">Your order has been placed successfully.</p>

          <div className="bg-[#fcfbf7] rounded-3xl p-6 mb-8 text-left border border-brand-primary/5">
            <div className="mb-4 pb-4 border-b border-brand-primary/5">
              <p className="text-[9px] uppercase font-black text-brand-primary/30 tracking-[0.2em] mb-2">Order Reference</p>
              <p className="text-lg font-bold text-brand-primary break-all">#{lastOrderDetails?.orderNumber}</p>
            </div>
            <div>
              <p className="text-[9px] uppercase font-black text-brand-primary/30 tracking-[0.2em] mb-1">Total Order Value</p>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-2xl font-bold text-brand-primary tracking-tight">₹{(lastOrderDetails?.totalAmount ?? successTotals.total ?? 0).toLocaleString()}</p>
                {successTotals.originalTotal > successTotals.total && (
                  <div className="flex flex-col">
                    <p className="text-[8px] sm:text-[9px] font-black text-green-600 uppercase tracking-[0.15em] whitespace-nowrap bg-green-50 px-2 py-0.5 rounded-full border border-green-100 italic">
                      Saved ₹{roundToTwo(successTotals.originalTotal - successTotals.total).toLocaleString()}
                    </p>
                    <span className="text-xs sm:text-base font-bold text-brand-primary/20 line-through decoration-brand-primary/30 leading-none mt-0.5">₹{successTotals.originalTotal.toLocaleString()}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-3 sm:space-y-4">
            <button
              onClick={() => router.push('/wholesalers/dashboard/orders')}
              className="w-full bg-brand-primary text-white py-4 sm:py-5 rounded-2xl font-bold uppercase tracking-[0.2em] text-[10px] shadow-xl hover:bg-brand-secondary transition-all"
            >
              Track Fulfillment
            </button>
            <button
              onClick={() => router.push('/wholesalers/dashboard')}
              className="w-full py-4 rounded-xl text-[10px] font-bold uppercase tracking-widest text-brand-primary/40 hover:text-brand-primary transition-all"
            >
              Return to Dashboard
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fcfbf7] selection:bg-brand-secondary/20 overflow-x-hidden">
      <style jsx global>{`
        input[type="number"]::-webkit-inner-spin-button,
        input[type="number"]::-webkit-outer-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        input[type="number"] {
          -moz-appearance: textfield;
        }
      `}</style>

      <main className="container mx-auto px-4 lg:px-8 pt-20 sm:pt-24 lg:pt-36 pb-24 sm:pb-32 max-w-6xl w-full">

        {/* Header Section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 mb-8 lg:mb-12">
          <div>
            <button onClick={() => router.push('/wholesalers/dashboard')} className="flex items-center gap-2 text-brand-primary/40 hover:text-brand-primary transition-colors mb-3 group">
              <Icon icon="solar:alt-arrow-left-linear" className="w-4 h-4 sm:w-5 sm:h-5 group-hover:-translate-x-1 transition-transform" />
              <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.2em]">Dashboard</span>
            </button>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif font-bold text-brand-primary">Shopping Cart</h1>
            <p className="text-[9px] sm:text-[10px] font-bold text-brand-secondary tracking-[0.2em] sm:tracking-[0.3em] uppercase mt-1">B2B Wholesaler Choice</p>
          </div>

          <div className="flex bg-white px-4 py-2 rounded-2xl border border-brand-primary/10 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.2)] items-center gap-3 w-fit sm:w-auto">
            <div className="w-8 h-8 sm:w-10 sm:h-10 bg-brand-primary rounded-xl flex items-center justify-center text-white font-bold text-sm sm:text-base">
              {groupedItems.length}
            </div>
            <div>
              <p className="text-[7px] sm:text-[8px] font-bold text-brand-primary/30 uppercase tracking-widest">Products</p>
              <p className="text-[10px] sm:text-xs font-bold text-brand-primary uppercase tracking-tight">In Cart</p>
            </div>
          </div>
        </div>

        {isLoading && cart.length === 0 ? (
          <div className="space-y-4">
            {[1, 2].map((i) => (
              <div key={i} className="bg-white h-28 sm:h-36 rounded-[24px] sm:rounded-[32px] border border-brand-primary/5 animate-pulse" />
            ))}
          </div>
        ) : cart.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-[40px] sm:rounded-[60px] p-6 sm:p-12 text-center border border-brand-primary/5 shadow-[0_40px_80px_-15px_rgba(0,0,0,0.05)] relative overflow-hidden"
          >
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-[300px] bg-brand-primary/2 blur-[80px] rounded-full -translate-y-1/2" />

            <div className="relative z-10">
              <div className="w-24 h-24 bg-brand-accent rounded-full flex items-center justify-center mx-auto mb-10 shadow-inner group">
                <Icon icon="solar:cart-large-2-linear" className="w-12 h-12 sm:w-16 sm:h-16 text-brand-primary/10 group-hover:scale-110 transition-transform duration-700" />
              </div>
              <h2 className="text-2xl sm:text-4xl font-serif font-bold text-brand-primary mb-4 tracking-tight uppercase">Your Registry is Empty</h2>
              <p className="text-[10px] sm:text-xs font-bold text-brand-primary/30 mb-8 w-full sm:max-w-md mx-auto uppercase tracking-[0.3em] leading-relaxed">
                Begin your journey through our divine masterpieces and curate your elite store inventory.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <button
                  onClick={() => router.push('/wholesalers/dashboard/collection/ready-stock')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-4 bg-brand-primary text-white px-12 py-5 rounded-[24px] text-[10px] font-black uppercase tracking-[0.2em] hover:bg-brand-secondary transition-all shadow-xl hover:-translate-y-1"
                >
                  <Icon icon="solar:box-bold" className="w-4 h-4" />
                  <span>Explore Ready Stock</span>
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 lg:gap-10 items-start">
            {/* Left: Product List */}
            <div className="space-y-4 min-w-0 w-full">
              <AnimatePresence mode="popLayout">
                {groupedItems.map((product) => (
                  <motion.div
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    key={product.id}
                    onClick={() => setSelectedProduct(product)}
                    className="w-full min-w-0 bg-white p-3.5 sm:p-4 rounded-[24px] sm:rounded-[32px] border border-brand-primary/10 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.07)] transition-all flex items-center gap-3.5 sm:gap-5 cursor-pointer group relative overflow-hidden"
                  >
                    <div className="absolute inset-x-0 top-0 h-1 bg-linear-to-r from-brand-secondary/40 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />

                    <div className="w-16 h-20 sm:w-24 sm:h-28 shrink-0 rounded-xl sm:rounded-2xl overflow-hidden bg-brand-accent border border-brand-primary/5 relative z-10">
                      <SmartImage
                        id={product.image}
                        alt={product.name}
                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-1000"
                      />
                    </div>

                    <div className="flex-1 min-w-0 overflow-hidden relative z-10">
                      {product.category && (
                        <p className="text-[8px] sm:text-[9px] font-bold text-brand-secondary uppercase tracking-widest mb-0.5 sm:mb-1 truncate">
                          {product.category}
                        </p>
                      )}
                      <h3 className="text-sm sm:text-lg lg:text-xl font-serif font-bold text-brand-primary leading-snug group-hover:text-brand-secondary transition-colors line-clamp-2 break-words">
                        {product.name}
                      </h3>

                      <div className="mt-1.5 sm:mt-2 flex flex-wrap gap-1.5 sm:gap-2">
                        <span className="text-[7px] sm:text-[9px] font-bold text-brand-primary/60 bg-brand-primary/5 px-2 py-0.5 sm:py-1 rounded-lg uppercase tracking-widest whitespace-nowrap">
                          {product.variantsInCart.length} Active {product.variantsInCart.length === 1 ? 'Design' : 'Designs'}
                        </span>
                        <span className="text-[7px] sm:text-[9px] font-bold text-brand-secondary bg-brand-secondary/10 px-2 py-0.5 sm:py-1 rounded-lg uppercase tracking-widest italic whitespace-nowrap">
                          {formatQty(product.totalQtyInCart, product.unit)}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 relative z-10 max-w-[115px] sm:max-w-[170px] pl-1">
                      <p className="text-[8px] sm:text-[9px] font-bold text-brand-primary/30 uppercase tracking-widest mb-0.5 italic hidden sm:block">Valuation</p>
                      <div className="flex flex-col items-end">
                        {product.originalTotalPrice > product.totalPrice && (
                          <span className="text-[11px] sm:text-sm font-bold text-brand-primary/25 line-through decoration-brand-primary/30 leading-tight whitespace-nowrap">
                            ₹{(product.originalTotalPrice || 0).toLocaleString()}
                          </span>
                        )}
                        <p className="text-base sm:text-2xl font-bold text-brand-primary tracking-tight leading-tight whitespace-nowrap">
                          ₹{(product.totalPrice || 0).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            {/* Right: Dedicated Summary Sidebar */}
            <div className="lg:sticky lg:top-36 space-y-6 w-full min-w-0">
              <div className="bg-white rounded-[32px] sm:rounded-[40px] p-6 sm:p-8 border border-brand-primary/10 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.08)]">
                <h3 className="text-xl font-serif font-bold text-brand-primary mb-6">Order Summary</h3>

                <div className="space-y-4 mb-8">
                  <div className="flex justify-between items-center gap-4 text-xs font-bold text-brand-primary/40 uppercase tracking-widest">
                    <span>Items</span>
                    <span className="text-brand-primary">{groupedItems.length} {groupedItems.length === 1 ? 'Product' : 'Products'}</span>
                  </div>
                  <div className="flex justify-between items-center gap-4 text-xs font-bold text-brand-primary/40 uppercase tracking-widest">
                    <span>Quantity</span>
                    <span className="text-brand-primary text-right">{summaryQuantityText}</span>
                  </div>

                  {originalCartTotal > cartTotal && (
                    <div className="pt-4 border-t border-brand-primary/5">
                      <div className="flex justify-between items-center gap-4 mb-1">
                        <span className="text-xs font-bold text-brand-primary/40 uppercase tracking-widest">Original Total</span>
                        <span className="text-sm font-bold text-brand-primary/25 line-through decoration-brand-primary/20">₹{originalCartTotal.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between items-center gap-4">
                        <span className="text-xs font-bold text-brand-primary/40 uppercase tracking-widest">Discount</span>
                        <span className="text-xs font-black text-green-600 bg-green-50 px-2 py-1 rounded-lg border border-green-100 whitespace-nowrap">
                          ₹{roundToTwo(originalCartTotal - cartTotal).toLocaleString()} Saved
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-end gap-4 mb-8 pt-6 border-t border-brand-primary/5">
                  <p className="text-[10px] font-bold text-brand-primary/30 uppercase tracking-[0.2em] mb-1.5">Total Amount</p>
                  <p className="text-3xl sm:text-4xl font-bold text-brand-primary tracking-tighter whitespace-nowrap">₹{(cartTotal || 0).toLocaleString()}</p>
                </div>

                <button
                  onClick={handleCheckout}
                  disabled={isProcessing}
                  className="w-full bg-brand-primary text-white py-5 rounded-[20px] font-bold uppercase tracking-[0.2em] text-xs shadow-2xl hover:bg-brand-secondary transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:grayscale group"
                >
                  {isProcessing ? (
                    <Icon icon="line-md:loading-loop" className="w-6 h-6" />
                  ) : (
                    <Icon icon="material-symbols:shopping-cart-checkout-rounded" className="w-6 h-6" />
                  )}
                  <span>{isProcessing ? "Processing..." : "Place Order"}</span>
                </button>

                <p className="text-[10px] text-center text-brand-primary/30 font-medium mt-6 leading-relaxed italic">
                  By placing this order, you authorize inventory preparation for your store.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Variant Management Popup */}
        <AnimatePresence>
          {selectedProduct && (() => {
            const liveProduct = groupedItems.find((p) => p.id === selectedProduct.id) || {
              ...selectedProduct,
              variantsInCart: [],
              totalPrice: 0,
              originalTotalPrice: 0,
              totalQtyInCart: 0
            };

            return (
              <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => {
                    setDraftInputs({});
                    setSelectedProduct(null);
                  }}
                  className="absolute inset-0 bg-brand-primary/80 backdrop-blur-md"
                />

                <motion.div
                  initial={{ y: 40, opacity: 0, scale: 0.97 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: 40, opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                  className="bg-white w-full max-w-2xl rounded-t-[32px] sm:rounded-3xl overflow-hidden shadow-2xl relative z-10 border border-brand-primary/5"
                >
                  {/* Popup Header */}
                  <div className="p-5 sm:p-8 bg-brand-primary relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-64 h-64 bg-brand-secondary/5 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl opacity-50" />

                    <div className="relative z-10 flex justify-between items-start gap-3">
                      <div className="flex gap-3.5 sm:gap-5 items-center flex-1 min-w-0">
                        <div className="w-14 h-16 sm:w-20 sm:h-24 rounded-xl sm:rounded-2xl overflow-hidden border border-white/20 shadow-2xl shrink-0 bg-white/10">
                          <SmartImage
                            id={liveProduct.image}
                            alt={liveProduct.name}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-[8px] sm:text-[10px] font-bold text-brand-secondary uppercase tracking-[0.3em] mb-1 italic">Inventory</p>
                          <h2 className="text-base sm:text-2xl font-serif font-bold text-white leading-snug line-clamp-2 break-words">
                            {liveProduct.name}
                          </h2>
                          <p className="text-[9px] sm:text-[10px] font-bold text-white/40 uppercase tracking-widest mt-1 sm:mt-1.5">
                            Ordering in {liveProduct.unit?.toUpperCase() === "DOZEN" ? "Dozens (12 Pcs)" : "Pieces"}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setDraftInputs({});
                          setSelectedProduct(null);
                        }}
                        className="shrink-0 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 transition-all border border-white/10"
                      >
                        <Icon icon="lucide:x" className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {/* Variant List */}
                  <div className="p-2.5 sm:p-4 max-h-[58vh] sm:max-h-[50vh] overflow-y-auto overflow-x-hidden no-scrollbar bg-[#f8f7f3]">
                    <div className="space-y-2">
                      {(liveProduct.allAvailableVariants.length > 0 ? liveProduct.allAvailableVariants : [{ name: 'Base' }]).map((availableV, idx) => {
                        const vName = availableV.name || null;
                        const normalizedVariant = vName === 'Base' ? null : vName;
                        const inputKey = `${liveProduct.id}::${normalizedVariant ?? 'BASE'}`;
                        const isDozen = liveProduct.unit?.toUpperCase() === "DOZEN";
                        const step = isDozen ? 12 : 1;

                        const inCart = liveProduct.variantsInCart.find(
                          (item) => (item.variantName || null) === normalizedVariant
                        );

                        const currentQty = inCart ? inCart.quantity : 0;
                        const computed = getEffectiveProductPrice(liveProduct, normalizedVariant);
                        const vPrice = inCart ? roundToTwo(inCart.price) : computed.price;
                        const vMrp = inCart ? roundToTwo(inCart.originalPrice || inCart.price) : computed.originalPrice;
                        const displayedInputVal = Object.prototype.hasOwnProperty.call(draftInputs, inputKey)
                          ? draftInputs[inputKey]
                          : (isDozen ? (currentQty / 12 || "") : (currentQty || ""));

                        return (
                          <div
                            key={idx}
                            className={`bg-white p-3 sm:p-4 rounded-2xl sm:rounded-3xl border ${currentQty > 0 ? 'border-brand-secondary/20 shadow-sm' : 'border-brand-primary/5 opacity-70'} flex items-center justify-between gap-2.5 sm:gap-4 group hover:border-brand-secondary/30 transition-all min-w-0`}
                          >
                            {/* Info Section */}
                            <div className="flex-1 min-w-0">
                              <p className="font-bold text-brand-primary text-xs sm:text-base uppercase tracking-wider line-clamp-2 break-words">
                                {vName === 'Base' ? 'Base Design' : vName}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                                {vMrp > vPrice && (
                                  <span className="text-[9px] sm:text-xs font-bold text-brand-primary/25 line-through">₹{(vMrp || 0).toLocaleString()}</span>
                                )}
                                <p className="text-[10px] sm:text-sm text-brand-secondary font-black tracking-widest uppercase">
                                  ₹{(vPrice || 0).toLocaleString()}<span className="text-[8px] opacity-40 ml-0.5">/pc</span>
                                </p>
                              </div>
                            </div>

                            {/* Stepper Center Section */}
                            <div className="flex flex-col items-center shrink-0">
                              <div className="flex items-center gap-1 sm:gap-2 bg-white p-1 rounded-xl sm:rounded-2xl border border-brand-primary/5 shadow-inner">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDraftInputs((prev) => {
                                      const next = { ...prev };
                                      delete next[inputKey];
                                      return next;
                                    });
                                    const newQty = Math.max(0, currentQty - step);
                                    if (newQty === 0 && currentQty > 0) {
                                      removeFromCart(liveProduct.id, normalizedVariant);
                                    } else if (newQty > 0) {
                                      updateQuantity(liveProduct.id, normalizedVariant, newQty);
                                    }
                                  }}
                                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-white border border-brand-primary/5 shadow-sm flex items-center justify-center text-brand-primary hover:bg-brand-primary hover:text-white transition-all active:scale-90"
                                >
                                  <Icon icon="lucide:minus" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                </button>

                                <input
                                  type="number"
                                  min="0"
                                  value={displayedInputVal}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setDraftInputs((prev) => ({ ...prev, [inputKey]: raw }));
                                    if (raw === "") return;
                                    const val = parseInt(raw, 10);
                                    if (isNaN(val) || val < 0) return;
                                    const newQty = val * step;
                                    if (newQty > 0) {
                                      if (currentQty === 0) {
                                        addToCart(buildProductPayload(liveProduct), newQty, normalizedVariant, vPrice, vMrp);
                                      } else {
                                        updateQuantity(liveProduct.id, normalizedVariant, newQty);
                                      }
                                    }
                                  }}
                                  onBlur={() => {
                                    const raw = draftInputs[inputKey];
                                    setDraftInputs((prev) => {
                                      const next = { ...prev };
                                      delete next[inputKey];
                                      return next;
                                    });
                                    if (raw === undefined) return;
                                    const val = raw === "" ? 0 : parseInt(raw, 10);
                                    if (isNaN(val) || val <= 0) {
                                      if (currentQty > 0) {
                                        removeFromCart(liveProduct.id, normalizedVariant);
                                      }
                                    }
                                  }}
                                  className="w-8 sm:w-11 text-center font-bold font-serif text-sm sm:text-lg text-brand-primary bg-transparent border-none outline-none p-0 appearance-none"
                                  placeholder="0"
                                />

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDraftInputs((prev) => {
                                      const next = { ...prev };
                                      delete next[inputKey];
                                      return next;
                                    });
                                    const newQty = currentQty + step;
                                    if (currentQty === 0) {
                                      addToCart(buildProductPayload(liveProduct), step, normalizedVariant, vPrice, vMrp);
                                    } else {
                                      updateQuantity(liveProduct.id, normalizedVariant, newQty);
                                    }
                                  }}
                                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-white border border-brand-primary/5 shadow-sm flex items-center justify-center text-brand-primary hover:bg-brand-primary hover:text-white transition-all active:scale-90"
                                >
                                  <Icon icon="lucide:plus" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                                </button>
                              </div>
                              {isDozen && currentQty > 0 && (
                                <p className="text-[7px] text-brand-secondary font-black uppercase mt-1">({currentQty} Pcs)</p>
                              )}
                            </div>

                            {/* Valuation Section */}
                            <div className="text-right min-w-[68px] sm:min-w-[105px] border-l border-brand-primary/5 pl-2.5 sm:pl-4 shrink-0">
                              <p className="text-[7px] sm:text-[9px] font-black text-brand-primary/20 uppercase tracking-[0.15em] mb-0.5 italic">Value</p>
                              <div className="flex flex-col items-end">
                                {vMrp * currentQty > vPrice * currentQty && (
                                  <span className="text-[9px] sm:text-xs font-bold text-brand-primary/20 line-through leading-none mb-0.5">
                                    ₹{roundToTwo(vMrp * currentQty).toLocaleString()}
                                  </span>
                                )}
                                <p className={`font-bold text-sm sm:text-xl tracking-tighter leading-none whitespace-nowrap ${currentQty > 0 ? 'text-brand-primary' : 'text-brand-primary/15'}`}>
                                  ₹{roundToTwo(vPrice * currentQty).toLocaleString()}
                                </p>
                              </div>
                            </div>

                            {currentQty > 0 && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDraftInputs((prev) => {
                                    const next = { ...prev };
                                    delete next[inputKey];
                                    return next;
                                  });
                                  removeFromCart(liveProduct.id, normalizedVariant);
                                }}
                                className="p-1.5 text-brand-primary/20 hover:text-red-500 transition-colors shrink-0"
                                aria-label="Remove item"
                              >
                                <Icon icon="solar:trash-bin-trash-bold" className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Popup Footer */}
                  <div className="p-5 sm:p-8 border-t border-brand-primary/5 flex flex-col sm:flex-row items-center justify-between bg-white gap-4 relative z-10">
                    <div className="text-center sm:text-left w-full sm:w-auto">
                      <p className="text-xs font-bold text-brand-primary/30 uppercase tracking-[0.2em] mb-1">Subtotal Valuation</p>
                      <div className="flex items-end justify-center sm:justify-start gap-2">
                        <p className="text-2xl sm:text-4xl font-bold text-brand-primary tracking-tight">₹{(liveProduct.totalPrice || 0).toLocaleString()}</p>
                        {liveProduct.originalTotalPrice > liveProduct.totalPrice && (
                          <span className="text-sm sm:text-xl font-bold text-brand-primary/25 line-through decoration-brand-primary/30 mb-1">
                            ₹{(liveProduct.originalTotalPrice || 0).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        setDraftInputs({});
                        setSelectedProduct(null);
                      }}
                      className="w-full sm:w-auto px-10 py-4 sm:py-5 bg-brand-primary text-white font-bold rounded-2xl sm:rounded-[20px] uppercase tracking-[0.2em] text-[10px] shadow-xl hover:bg-brand-secondary transition-all"
                    >
                      Save
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}
        </AnimatePresence>
      </main>

      {/* Background Decorative Blur */}
      <div className="fixed inset-0 pointer-events-none -z-10 overflow-hidden">
        <div className="absolute top-[-10%] right-[-10%] w-[60%] sm:w-[50%] aspect-square bg-brand-secondary/5 rounded-full blur-[80px] sm:blur-[120px]" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[50%] sm:w-[40%] aspect-square bg-brand-primary/5 rounded-full blur-[80px] sm:blur-[120px]" />
      </div>
    </div>
  );
}
