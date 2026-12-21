import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { decrypt } from "@/lib/session";
import prisma from "@/lib/prisma";
import { checkRateLimit } from "@/lib/rateLimit";
import { getEffectiveProductPrice, roundToTwo } from "@/lib/utils";

export async function POST(req) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("user_session")?.value;
    const session = await decrypt(token);

    if (!session || session.role !== "USER") {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0] || '0.0.0.0';

    // Rate Limit: 50 orders per hour (Safe for wholesalers)
    const { allowed } = await checkRateLimit(ip, 'order', 50);
    if (!allowed) {
      return NextResponse.json({
        error: "Too many orders in a short time. Please wait a moment."
      }, { status: 429 });
    }

    const { items } = await req.json();

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: "Cannot process empty registry" }, { status: 400 });
    }

    const productIds = [...new Set(items.map((item) => item.id).filter(Boolean))];
    if (productIds.length === 0) {
      return NextResponse.json({ error: "Invalid cart items" }, { status: 400 });
    }

    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds } }
    });
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    const validatedItems = [];
    for (const item of items) {
      const dbProduct = productMap.get(item.id);
      const quantity = parseInt(item.quantity, 10);
      if (!dbProduct || !Number.isFinite(quantity) || quantity <= 0) {
        return NextResponse.json({ error: "Invalid product or quantity in cart" }, { status: 400 });
      }
      const normalizedVariant =
        item.variantName && item.variantName !== "BASE" && item.variantName !== "Base"
          ? item.variantName
          : null;
      const { price, originalPrice } = getEffectiveProductPrice(dbProduct, normalizedVariant);
      validatedItems.push({
        productId: dbProduct.id,
        quantity,
        price,
        originalPrice,
        variantName: normalizedVariant,
      });
    }

    const computedTotal = roundToTwo(
      validatedItems.reduce((acc, it) => acc + it.price * it.quantity, 0)
    );
    const originalTotal = roundToTwo(
      validatedItems.reduce((acc, it) => acc + it.originalPrice * it.quantity, 0)
    );

    const newOrder = await prisma.$transaction(async (tx) => {
      // 1. Format Date (DDMMYY)
      const now = new Date();
      const dd = String(now.getDate()).padStart(2, "0");
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const yy = String(now.getFullYear()).slice(-2);
      const dateStr = `${dd}${mm}${yy}`;

      // 2. Find highest sequence used today to avoid unique collisions
      const todaysOrders = await tx.order.findMany({
        where: { orderNumber: { startsWith: `SSD-${dateStr}-` } },
        select: { orderNumber: true },
      });
      let maxSeq = 0;
      for (const existingOrder of todaysOrders) {
        const parts = existingOrder.orderNumber.split("-");
        const seq = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
      }

      const finalOrderNumber = `SSD-${dateStr}-${maxSeq + 1}`;

      const order = await tx.order.create({
        data: {
          orderNumber: finalOrderNumber,
          wholesalerId: session.userId,
          totalAmount: computedTotal,
          originalTotal,
          status: "PENDING",
          items: {
            create: validatedItems,
          },
        },
        include: { wholesaler: true }
      });
      return order;
    });

    return NextResponse.json({ success: true, order: newOrder });
  } catch (error) {
    console.error("🚨 CHECKOUT ERROR:", error);
    return NextResponse.json({ error: "Failed to process fulfillment request" }, { status: 500 });
  }
}
