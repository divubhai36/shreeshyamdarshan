export const roundToTwo = (num) => {
  if (num === null || num === undefined) return num;
  const value = typeof num === 'string' ? parseFloat(num) : num;
  if (isNaN(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
};

export const getEffectiveProductPrice = (product, variantName = null) => {
  if (!product) return { price: 0, originalPrice: 0 };

  const variants = Array.isArray(product.variants) ? product.variants : [];
  const normalizedVariant =
    variantName && variantName !== 'BASE' && variantName !== 'Base'
      ? variantName
      : null;
  const variantObj = normalizedVariant
    ? variants.find((v) => v.name === normalizedVariant)
    : null;

  const rawOriginal = variantObj
    ? (parseFloat(variantObj.price) || 0)
    : (parseFloat(product.price) || 0);

  let effectivePrice = rawOriginal;

  if (product.isOfferProduct) {
    const discountPercent = parseFloat(product.discountPercent) || 0;
    if (variantObj) {
      if (discountPercent > 0) {
        effectivePrice = rawOriginal * (1 - discountPercent / 100);
      }
    } else if (
      product.offerPrice !== null &&
      product.offerPrice !== undefined &&
      product.offerPrice !== ''
    ) {
      effectivePrice = parseFloat(product.offerPrice) || 0;
    } else if (discountPercent > 0) {
      effectivePrice = rawOriginal * (1 - discountPercent / 100);
    }
  }

  return {
    price: roundToTwo(effectivePrice),
    originalPrice: roundToTwo(rawOriginal),
  };
};
