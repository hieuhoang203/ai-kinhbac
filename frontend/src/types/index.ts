export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

export interface SourceCategory {
  id: string;
  slug?: string;
  name: string;
  parentId?: string | null;
  parentName?: string | null;
  path: string[];
  description?: string | null;
  icon?: string | null;
  imageUrl?: string | null;
  minPrice?: number | null;
  position: number;
  productCount: number;
}

export type SourceCode = "ALTIVOX" | "LEHAI" | "CAT_AI" | "YUMIKO_SHOP" | "MATRIX_DIGITAL";

export interface SourceProduct {
  id: string;
  sourceCode?: SourceCode;
  rawProductId?: string;
  productType?: "account" | "slot" | "upgrade_account" | string | null;
  purchaseType?: "instant" | "chatgpt_business" | string | null;
  quantityFixed?: number | null;
  maxQuantityPerOrder?: number | null;
  name: string;
  nameRaw?: string | null;
  description?: string | null;
  price: number;
  available?: number | null;
  categoryId?: string | null;
  categorySlug?: string | null;
  category?: string | null;
  categoryName?: string | null;
  parentCategoryId?: string | null;
  parentCategoryName?: string | null;
  categoryPath: string[];
  position: number;
  productFamily?: string | null;
  accountType?: string | null;
  durationType?: string | null;
  deliveryMode?: string | null;
  warrantyPolicy?: string | null;
  warrantyDays?: number | null;
  isUpgradeAccount: boolean;
  requiresCustomerEmail: boolean;
  imageUrl?: string | null;
}

export interface SourceCatalogResponse {
  success: boolean;
  categories: SourceCategory[];
  products: SourceProduct[];
  message?: string;
}

export interface SourceBalanceResponse {
  success: boolean;
  connectionId?: string | null;
  balance: number;
  currency: string;
  updatedAt?: string;
  message?: string;
}

export interface SourceOrderResponse {
  success: boolean;
  inProgress?: boolean;
  orderCode?: string;
  deliveredText?: string;
  refunded?: boolean;
  message?: string;
  status?: string;
  productName?: string;
  quantity?: number;
  totalPrice?: number;
  createdAt?: string;
}

export interface LocalOrderHistoryItem {
  id?: number;
  orderCode: string;
  clientOrderCode: string;
  productName: string;
  quantity: number;
  totalAmount: number;
  paymentStatus?: string;
  status: string;
  customerEmail?: string;
  deliveredText?: string;
  createdAt: string;
  hasWarranty?: boolean;
  warrantyLabel?: string;
  warrantyUnit?: "NONE" | "H" | "D" | "W" | "M" | "Y";
  remainingDisplay?: string;
  usedDisplay?: string;
  remainingPercent?: number;
  warrantyDays?: number;
  daysUsed?: number;
  remainingDays?: number;
  warrantyRefundValue?: number;
  warrantyStatus?: "NONE" | "ACTIVE" | "CLAIMED" | "EXPIRED";
}

export interface ReferralInfo {
  referralLink: string;
  referralCount: number;
  rewardBalance: number;
  referrerReward: number;
  newUserDiscount: number;
}

export interface RecentPublicOrder {
  buyer: string;
  productName: string;
  time: string;
}

export interface RestockNotificationMetadata {
  productId?: string;
  productName?: string;
  addedQty?: number;
  stockQty?: number;
  priceVnd?: number;
}

export interface AppNotification {
  id: number;
  title: string;
  body: string;
  type: "ADMIN" | "RESTOCK" | "PROMO" | "SYSTEM";
  metadata?: RestockNotificationMetadata | null;
  isRead: boolean;
  createdAt: string;
}

export interface WalletWithdrawalItem {
  id: number;
  requestCode: string;
  amount: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  adminNote?: string | null;
  createdAt: string;
  processedAt?: string | null;
}

export interface WalletState {
  minWithdraw: number;
  rewardBalance: number;
  referralCount: number;
  qrImageUrl: string | null;
  bankNote: string;
  withdrawals: WalletWithdrawalItem[];
}

export interface PayOsPaymentSession {
  success: boolean;
  orderCode: number;
  description: string;
  amount: number;
  paymentLinkId?: string;
  checkoutUrl?: string;
  qrCode?: string;
  qrDataUrl?: string;
  accountNumber?: string;
  accountName?: string;
  bin?: string;
  status: string;
  orderToken: string;
  message?: string;
}

export interface PayOsStatusResponse {
  success: boolean;
  orderCode: number;
  status: string;
  amountPaid?: number;
  amountRemaining?: number;
  fulfillment?: SourceOrderResponse | null;
  message?: string;
}

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}
