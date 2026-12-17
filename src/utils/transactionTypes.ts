import { t, type MessageKey } from '../i18n';
import { PTransactionType } from '../types/portfolioModel';

export const TRANSACTION_TYPE_KEYS: readonly {
  value: PTransactionType;
  key: MessageKey;
}[] = [
  { value: PTransactionType.PURCHASE, key: 'tx.type.purchase' },
  { value: PTransactionType.SALE, key: 'tx.type.sale' },
  { value: PTransactionType.INBOUND_DELIVERY, key: 'tx.type.inboundDelivery' },
  { value: PTransactionType.OUTBOUND_DELIVERY, key: 'tx.type.outboundDelivery' },
  { value: PTransactionType.SECURITY_TRANSFER, key: 'tx.type.securityTransfer' },
  { value: PTransactionType.CASH_TRANSFER, key: 'tx.type.cashTransfer' },
  { value: PTransactionType.DEPOSIT, key: 'tx.type.deposit' },
  { value: PTransactionType.REMOVAL, key: 'tx.type.removal' },
  { value: PTransactionType.DIVIDEND, key: 'tx.type.dividend' },
  { value: PTransactionType.INTEREST, key: 'tx.type.interest' },
  { value: PTransactionType.INTEREST_CHARGE, key: 'tx.type.interestCharge' },
  { value: PTransactionType.TAX, key: 'tx.type.tax' },
  { value: PTransactionType.TAX_REFUND, key: 'tx.type.taxRefund' },
  { value: PTransactionType.FEE, key: 'tx.type.fee' },
  { value: PTransactionType.FEE_REFUND, key: 'tx.type.feeRefund' },
];

const TYPE_KEYS = new Map<PTransactionType, MessageKey>(
  TRANSACTION_TYPE_KEYS.map((opt) => [opt.value, opt.key]),
);

export const transactionTypeLabel = (type: PTransactionType): string => {
  const key = TYPE_KEYS.get(type);
  return key ? t(key) : t('tx.type.unknown', { type });
};

