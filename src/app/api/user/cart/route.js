import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decrypt } from "@/lib/session";
import prisma from "@/lib/prisma";
import { getEffectiveProductPrice } from "@/lib/utils";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("user_session")?.value;
    const session = await decrypt(token);

    if (!session || session.role !== "USER") {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    const cartItems = await prisma.cartItem.findMany({
      where: { wholesalerId: session.userId },
      include: { product: { include: { category: true } } },
    });

    // Map to include product info, category name, and authoritative pricing
    const mappedCart = cartItems.map((item) => {
      const normalizedVariant = item.variantName === "BASE" ? null : item.variantName;
      const { price, originalPrice } = getEffectiveProductPrice(item.product, normalizedVariant);
      return {
        ...item.product,
        id: item.productId,
        productId: item.product.productId,
        category: item.product.category?.name || "Unknown",
        quantity: item.quantity,
        variantName: normalizedVariant,
        price,
        originalPrice,
        image: item.product.images?.[0] || "/images/hero.webp"
      };
    });

    return NextResponse.json({ success: true, cart: mappedCart });
  } catch (error) {
    console.error("🚨 USER CART FETCH FAILED:", error);
    return NextResponse.json({ error: "Failed to retrieve cart" }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("user_session")?.value;
    const session = await decrypt(token);

    if (!session || session.role !== "USER") {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    const body = await req.json();
    const { productId, quantity, variantName, action } = body;
    const vName = variantName || "BASE";
    const numQuantity = parseInt(quantity, 10) || 0;

    // Handle "BULK_ADD" action from multiple variant selection
    if (action === "BULK_ADD") {
      const { items } = body;
      if (!Array.isArray(items) || items.length === 0) {
        return NextResponse.json({ error: "Items array is required" }, { status: 400 });
      }
      const ids = [...new Set(items.map((it) => it.productId).filter(Boolean))];
      const dbProducts = await prisma.product.findMany({ where: { id: { in: ids } } });
      const productMap = new Map(dbProducts.map((p) => [p.id, p]));

      for (const item of items) {
        const dbProduct = productMap.get(item.productId);
        const itemQty = parseInt(item.quantity, 10) || 0;
        if (!dbProduct || itemQty <= 0) continue;

        const itemVariant = item.variantName || "BASE";
        const { price: itemPrice, originalPrice: itemOriginalPrice } = getEffectiveProductPrice(
          dbProduct,
          itemVariant === "BASE" ? null : itemVariant
        );

        await prisma.cartItem.upsert({
          where: {
            wholesalerId_productId_variantName: {
              wholesalerId: session.userId,
              productId: item.productId,
              variantName: itemVariant,
            },
          },
          update: {
            quantity: { increment: itemQty },
            price: itemPrice,
            originalPrice: itemOriginalPrice
          },
          create: {
            wholesalerId: session.userId,
            productId: item.productId,
            quantity: itemQty,
            variantName: itemVariant,
            price: itemPrice,
            originalPrice: itemOriginalPrice
          },
        });
      }
      return NextResponse.json({ success: true, message: "Bulk items added" });
    }

    // Handle "CLEAR_CART" action
    if (action === "CLEAR_CART") {
      await prisma.cartItem.deleteMany({
        where: { wholesalerId: session.userId }
      });
      return NextResponse.json({ success: true, message: "Cart cleared" });
    }

    if (!productId) {
      return NextResponse.json({ error: "Product ID is required" }, { status: 400 });
    }

    // If quantity is 0 or less, remove the item
    if (numQuantity <= 0) {
      await prisma.cartItem.deleteMany({
        where: {
          wholesalerId: session.userId,
          productId: productId,
          variantName: vName,
        }
      });
      return NextResponse.json({ success: true, message: "Item removed" });
    }

    const dbProduct = await prisma.product.findUnique({ where: { id: productId } });
    if (!dbProduct) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const { price: numPrice, originalPrice: numOriginalPrice } = getEffectiveProductPrice(
      dbProduct,
      vName === "BASE" ? null : vName
    );

    // Upsert logic for adding/updating (absolute quantity updates)
    await prisma.cartItem.upsert({
      where: {
        wholesalerId_productId_variantName: {
          wholesalerId: session.userId,
          productId: productId,
          variantName: vName,
        },
      },
      update: {
        quantity: numQuantity,
        price: numPrice,
        originalPrice: numOriginalPrice
      },
      create: {
        wholesalerId: session.userId,
        productId: productId,
        quantity: numQuantity,
        variantName: vName,
        price: numPrice,
        originalPrice: numOriginalPrice
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("🚨 USER CART UPDATE FAILED:", error);
    return NextResponse.json({ error: "Failed to update cart" }, { status: 500 });
  }
}
