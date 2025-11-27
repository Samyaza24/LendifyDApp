// Utility functions for formatting amounts and validating files

export const formatNumberWithCommas = (value) => {
  if (!value) return '';
  
  // Remove non-numeric characters except decimal point
  const numericValue = value.toString().replace(/[^0-9.]/g, '');
  
  // Split by decimal point
  const parts = numericValue.split('.');
  
  // Format the integer part with commas
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  
  // Limit to 2 decimal places
  if (parts[1]) {
    parts[1] = parts[1].substring(0, 2);
  }
  
  return parts.join('.');
};

export const removeCommas = (value) => {
  return value.toString().replace(/,/g, '');
};

export const isValidImageUrl = (url) => {
  if (!url) return false;
  
  // Accept various image formats and common file sharing platforms
  const validExtensions = /\.(jpg|jpeg|png|gif|bmp|svg|webp|pdf)(\?.*)?$/i;
  const validPlatforms = /(imgur\.com|imgbb\.com|drive\.google\.com|dropbox\.com|ibb\.co|postimg\.cc)/i;
  
  // Check if URL ends with valid extension or is from a valid platform
  return validExtensions.test(url) || validPlatforms.test(url);
};

export const getImageFileExtension = (url) => {
  const match = url.match(/\.([a-zA-Z0-9]+)(\?|$)/);
  return match ? match[1].toLowerCase() : null;
};

export const isAcceptedImageFormat = (url) => {
  const extension = getImageFileExtension(url);
  const acceptedFormats = ['jpg', 'jpeg', 'png', 'pdf', 'svg', 'gif', 'webp'];
  return extension && acceptedFormats.includes(extension);
};
