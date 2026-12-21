"use client";
import React, { useState, useEffect } from 'react';
import { Icon } from '@iconify/react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'framer-motion';
import SmartImage from '@/components/SmartImage';
import { roundToTwo } from '@/lib/utils';

const STATUS_COLORS = {
   PENDING: "bg-amber-50 text-amber-600 border-amber-200",
   APPROVED: "bg-blue-50 text-blue-600 border-blue-200",
   DISPATCHED: "bg-indigo-50 text-indigo-600 border-indigo-200",
   COMPLETED: "bg-emerald-50 text-emerald-600 border-emerald-200",
   CANCELLED: "bg-rose-50 text-rose-600 border-rose-200",
};

const STATUS_DOTS = {
   PENDING: "bg-amber-500",
   APPROVED: "bg-blue-500",
   DISPATCHED: "bg-indigo-500",
   COMPLETED: "bg-emerald-500",
   CANCELLED: "bg-rose-500",
};

const getUnitSummary = (items = []) => {
   let totalDozens = 0;
   let totalPieces = 0;
   items.forEach((it) => {
      const qty = Number(it.quantity) || 0;
      if (it.product?.unit?.toLowerCase() === "dozen") {
         totalDozens += Math.floor(qty / 12);
         totalPieces += qty % 12;
      } else {
         totalPieces += qty;
      }
   });
   const parts = [];
   if (totalDozens > 0) parts.push(`${totalDozens} Doz`);
   if (totalPieces > 0) parts.push(`${totalPieces} Pcs`);
   return parts.join(', ') || '0 Pcs';
};

export default function OrdersPage() {
   const [activeOrder, setActiveOrder] = useState(null);
   const router = useRouter();

   const { data: orders = [], isLoading: loading } = useQuery({
      queryKey: ['user-orders'],
      queryFn: async () => {
         const res = await fetch("/api/user/orders");
         const dt = await res.json();
         if (!dt.success) throw new Error("Load failed");
         return dt.orders;
      },
      staleTime: 5 * 60 * 1000,
   });

   useEffect(() => {
      const isLogged = document.cookie.split(';').some(c => c.trim().startsWith('ssd_wholesale_logged=true'));
      if (!isLogged && !localStorage.getItem('ssd_user')) {
         router.push('/login?callbackUrl=/wholesalers/dashboard/orders');
      }
   }, [router]);

   return (
      <div className="min-h-screen bg-[#fcfbf7] overflow-x-hidden">
         <main className="container mx-auto px-3.5 sm:px-6 lg:px-8 pt-20 sm:pt-24 lg:pt-32 pb-20 max-w-2xl">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 mb-5 sm:mb-8">
               <div className="flex items-center gap-3 min-w-0">
                  <button
                     onClick={() => router.push('/wholesalers/dashboard')}
                     className="p-2.5 sm:p-3 bg-white rounded-xl sm:rounded-2xl border border-brand-primary/8 text-brand-primary hover:bg-brand-primary hover:text-white transition-all shadow-sm shrink-0 flex items-center gap-1.5 group"
                     aria-label="Back to dashboard"
                  >
                     <Icon icon="solar:alt-arrow-left-bold" className="w-4 h-4 sm:w-5 sm:h-5 group-hover:-translate-x-0.5 transition-transform" />
                     <span className="text-[10px] font-bold uppercase tracking-widest hidden sm:inline">Back</span>
                  </button>
                  <div className="min-w-0">
                     <h1 className="text-2xl sm:text-3xl font-serif font-bold text-brand-primary leading-tight truncate">Order History</h1>
                     <p className="text-[9px] sm:text-[10px] font-bold text-brand-secondary uppercase tracking-[0.2em] mt-0.5">Track your B2B orders</p>
                  </div>
               </div>

               {!loading && orders.length > 0 && (
                  <div className="shrink-0 bg-white px-3 py-1.5 rounded-xl border border-brand-primary/8 shadow-sm text-center">
                     <p className="text-sm font-black text-brand-primary leading-none">{orders.length}</p>
                     <p className="text-[8px] font-bold text-brand-primary/35 uppercase tracking-wider mt-0.5">Orders</p>
                  </div>
               )}
            </div>

            {loading ? (
               <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                     <div key={i} className="bg-white h-32 rounded-2xl border border-brand-primary/5 animate-pulse p-4" />
                  ))}
               </div>
            ) : orders.length === 0 ? (
               <div className="bg-white p-8 sm:p-14 rounded-3xl sm:rounded-[40px] text-center border border-brand-primary/5 shadow-xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-6 opacity-5 pointer-events-none">
                     <Icon icon="solar:document-text-bold-duotone" className="w-32 h-32 sm:w-40 sm:h-40" />
                  </div>
                  <div className="w-18 h-18 sm:w-22 sm:h-22 bg-brand-primary/5 rounded-full flex items-center justify-center mx-auto mb-5 sm:mb-7">
                     <Icon icon="solar:clipboard-check-bold-duotone" className="w-9 h-9 sm:w-11 sm:h-11 text-brand-primary/25" />
                  </div>
                  <h3 className="text-xl sm:text-2xl font-serif font-bold text-brand-primary">No Orders Yet</h3>
                  <p className="text-xs sm:text-sm text-brand-primary/50 mt-2.5 leading-relaxed max-w-xs mx-auto">
                     You haven&apos;t initiated any procurements yet. Explore our vault to begin your registry.
                  </p>
                  <button
                     onClick={() => router.push('/wholesalers/dashboard')}
                     className="mt-7 w-full sm:w-auto bg-brand-primary text-white px-8 py-3.5 sm:py-4 rounded-xl sm:rounded-2xl font-bold uppercase tracking-widest text-[10px] shadow-lg hover:bg-brand-secondary transition-all"
                  >
                     Explore Vault
                  </button>
               </div>
            ) : (
               <div className="space-y-3 sm:space-y-3.5">
                  {orders.map((order) => {
                     const originalTotal = roundToTwo(
                        order.items.reduce((acc, it) => acc + (it.originalPrice || it.price) * it.quantity, 0)
                     );
                     const totalAmount = roundToTwo(order.totalAmount || 0);
                     const savings = roundToTwo(originalTotal - totalAmount);
                     const unitSummary = getUnitSummary(order.items);
                     const isOpen = activeOrder === order.id;

                     return (
                        <div
                           key={order.id}
                           className="bg-white rounded-2xl sm:rounded-3xl border border-brand-primary/8 shadow-sm overflow-hidden transition-shadow hover:shadow-md"
                        >
                           {/* Order Card Header (Clickable) */}
                           <button
                              type="button"
                              className="w-full text-left p-3.5 sm:p-5 cursor-pointer active:bg-brand-primary/[0.02] transition-colors"
                              onClick={() => setActiveOrder(isOpen ? null : order.id)}
                           >
                              <div className="flex flex-col gap-3">
                                 {/* Top Row: Order Number & Status */}
                                 <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                       <span className={`w-2 h-2 rounded-full shrink-0 ${STATUS_DOTS[order.status] || 'bg-gray-400'}`} />
                                       <span className="text-[11px] sm:text-xs font-black text-brand-primary/50 uppercase tracking-wider truncate">
                                          #{order.orderNumber}
                                       </span>
                                    </div>
                                    <span className={`shrink-0 text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${STATUS_COLORS[order.status] || 'bg-gray-50 text-gray-600 border-gray-200'}`}>
                                       {order.status}
                                    </span>
                                 </div>

                                 {/* Middle Row: Amount & Qty/Toggle */}
                                 <div className="flex items-center justify-between gap-3">
                                    <div className="min-w-0">
                                       <p className="text-xl sm:text-2xl font-black text-brand-primary tracking-tight leading-tight">
                                          ₹{totalAmount.toLocaleString()}
                                       </p>
                                       {savings > 0 ? (
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                             <span className="text-xs font-bold text-brand-primary/25 line-through whitespace-nowrap">
                                                ₹{originalTotal.toLocaleString()}
                                             </span>
                                             <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-100 whitespace-nowrap">
                                                Saved ₹{savings.toLocaleString()}
                                             </span>
                                          </div>
                                       ) : (
                                          <p className="text-[10px] font-semibold text-brand-primary/35 uppercase tracking-wider mt-0.5">
                                             Order Value
                                          </p>
                                       )}
                                    </div>

                                    <div className="flex items-center gap-2.5 shrink-0">
                                       <div className="text-right">
                                          <p className="text-[11px] font-bold text-brand-primary/70 leading-tight whitespace-nowrap">
                                             {unitSummary}
                                          </p>
                                          <p className="text-[9px] font-semibold text-brand-primary/35 uppercase tracking-wider mt-0.5 whitespace-nowrap">
                                             {order.items.length} {order.items.length === 1 ? 'Product' : 'Products'}
                                          </p>
                                       </div>
                                       <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 shrink-0 ${isOpen ? 'bg-brand-secondary text-white rotate-180 shadow-md shadow-brand-secondary/20' : 'bg-brand-primary/5 text-brand-primary'}`}>
                                          <Icon icon="solar:alt-arrow-down-outline" className="w-4 h-4" />
                                       </div>
                                    </div>
                                 </div>

                                 {/* Footer: Date */}
                                 <div className="pt-2.5 border-t border-brand-primary/5 flex items-center justify-between gap-2 text-brand-primary/40">
                                    <div className="flex items-center gap-1.5">
                                       <Icon icon="solar:calendar-minimalistic-bold-duotone" className="w-3.5 h-3.5 opacity-60" />
                                       <span className="text-[10px] font-bold uppercase tracking-wider">
                                          {new Date(order.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                                       </span>
                                    </div>
                                    <span className="text-[9px] font-bold uppercase tracking-widest text-brand-secondary">
                                       {isOpen ? 'Hide Items' : 'View Items'}
                                    </span>
                                 </div>
                              </div>
                           </button>

                           {/* Expanded Items */}
                           <AnimatePresence initial={false}>
                              {isOpen && (
                                 <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.25, ease: "easeOut" }}
                                    className="overflow-hidden bg-[#fcfbf7]/80 border-t border-brand-primary/5"
                                 >
                                    <div className="p-3 sm:p-4 space-y-2">
                                       <p className="text-[9px] font-black text-brand-primary/40 uppercase tracking-[0.2em] px-0.5 mb-1">
                                          Order Items ({order.items.length})
                                       </p>

                                       {order.items.map((it, i) => {
                                          const isDozen = it.product?.unit?.toLowerCase() === "dozen";
                                          const displayQty = isDozen
                                             ? `${Math.floor(it.quantity / 12)} Doz${it.quantity % 12 ? `, ${it.quantity % 12} Pcs` : ''}`
                                             : `${it.quantity} Pcs`;
                                          const lineTotal = roundToTwo(it.quantity * it.price);

                                          return (
                                             <div
                                                key={i}
                                                className="flex items-start gap-3 p-2.5 sm:p-3 bg-white rounded-xl sm:rounded-2xl border border-brand-primary/5 min-w-0"
                                             >
                                                <div className="w-14 h-14 sm:w-16 sm:h-16 bg-brand-primary/5 rounded-xl overflow-hidden shrink-0 border border-brand-primary/5">
                                                   {it.product?.images?.[0] ? (
                                                      <SmartImage
                                                         id={it.product.images[0]}
                                                         alt={it.product.name || 'Product'}
                                                         className="w-full h-full object-cover"
                                                      />
                                                   ) : (
                                                      <div className="w-full h-full flex items-center justify-center opacity-20">
                                                         <Icon icon="solar:box-minimalistic-bold-duotone" className="w-6 h-6 text-brand-primary" />
                                                      </div>
                                                   )}
                                                </div>

                                                <div className="flex-1 min-w-0">
                                                   <h5 className="font-serif font-bold text-brand-primary text-xs sm:text-sm leading-snug line-clamp-2 break-words">
                                                      {it.product?.name}
                                                   </h5>

                                                   <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                      <span className="text-[9px] font-bold text-brand-primary/60 bg-brand-primary/5 px-1.5 py-0.5 rounded uppercase tracking-wider whitespace-nowrap">
                                                         ID: {it.product?.productId || 'N/A'}
                                                      </span>
                                                      {it.variantName && (
                                                         <span className="text-[9px] font-bold text-brand-secondary bg-brand-secondary/10 px-1.5 py-0.5 rounded uppercase tracking-wider whitespace-nowrap">
                                                            {it.variantName}
                                                         </span>
                                                      )}
                                                   </div>

                                                   <div className="flex items-baseline justify-between gap-2 mt-2 pt-1.5 border-t border-brand-primary/5">
                                                      <div className="flex flex-wrap items-baseline gap-x-1.5 text-[10px] sm:text-xs min-w-0">
                                                         <span className="font-bold text-brand-primary/60 whitespace-nowrap">{displayQty}</span>
                                                         <span className="text-brand-primary/30">×</span>
                                                         <span className="font-bold text-brand-primary whitespace-nowrap">₹{roundToTwo(it.price).toLocaleString()}</span>
                                                         {it.originalPrice > it.price && (
                                                            <span className="text-[10px] text-brand-primary/25 line-through whitespace-nowrap">
                                                               ₹{roundToTwo(it.originalPrice).toLocaleString()}
                                                            </span>
                                                         )}
                                                      </div>
                                                      <span className="text-xs sm:text-sm font-black text-brand-secondary whitespace-nowrap shrink-0">
                                                         ₹{lineTotal.toLocaleString()}
                                                      </span>
                                                   </div>
                                                </div>
                                             </div>
                                          );
                                       })}
                                    </div>
                                 </motion.div>
                              )}
                           </AnimatePresence>
                        </div>
                     );
                  })}
               </div>
            )}
         </main>
      </div>
   );
}
