import React from 'react';
import { CheckCircle2, Loader2, PackageCheck, Truck, XCircle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { HarvestOrder, OrderStatus, UserRole } from '../../types/domain';
import {
  FreshnessBadge,
  OrderStatusBadge,
  UrgencyBadge,
} from '../ui/StatusBadges';

interface OrdersTableProps {
  orders: HarvestOrder[];
  viewerRole: UserRole;
  isLoading?: boolean;
  onUpdateStatus?: (orderId: string, status: OrderStatus) => Promise<void>;
}

export const OrdersTable: React.FC<OrdersTableProps> = ({
  orders,
  viewerRole,
  isLoading = false,
  onUpdateStatus,
}) => {
  const { t, translateCropName } = useLanguage();

  const sortedOrders = React.useMemo(
    () =>
      [...orders].sort((a, b) =>
        (b.createdAt || '').localeCompare(a.createdAt || '')
      ),
    [orders]
  );

  if (isLoading && sortedOrders.length === 0) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-sm font-semibold text-slate-600 shadow-sm">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
        <span>{t.common.loading}</span>
      </div>
    );
  }

  if (sortedOrders.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        {t.ordersTable.empty}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">{t.ordersTable.colOrderCrop}</th>
              <th className="px-4 py-3">
                {viewerRole === 'farmer'
                  ? t.ordersTable.colBuyer
                  : t.ordersTable.colFarmerBuyer}
              </th>
              <th className="px-4 py-3">{t.ordersTable.colQtyAmount}</th>
              <th className="px-4 py-3">{t.ordersTable.colRisk}</th>
              <th className="px-4 py-3">{t.ordersTable.colPickup}</th>
              <th className="px-4 py-3">{t.ordersTable.colStatus}</th>
              {viewerRole === 'farmer' && onUpdateStatus && (
                <th className="px-4 py-3 text-right">
                  {t.ordersTable.colActions}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedOrders.map((ord) => (
              <tr key={ord.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <p className="font-bold text-slate-900">
                    {translateCropName(ord.cropName)}
                  </p>
                  <p className="text-xs text-slate-400">#{ord.id}</p>
                </td>
                <td className="px-4 py-3">
                  {viewerRole === 'farmer' ? (
                    <>
                      <p className="font-semibold text-slate-800">
                        {ord.buyerOrganization}
                      </p>
                      <p className="text-xs text-slate-500">{ord.buyerName}</p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-slate-800">
                        {ord.farmerName} → {ord.buyerOrganization}
                      </p>
                      <p className="text-xs text-slate-500">{ord.buyerName}</p>
                    </>
                  )}
                </td>
                <td className="px-4 py-3">
                  <p className="font-semibold text-slate-900">
                    {ord.quantityKg} {t.common.kg}
                  </p>
                  <p className="text-xs text-slate-500">
                    ₹{ord.totalAmount.toLocaleString('en-IN')} (@ ₹
                    {ord.agreedPricePerKg}
                    {t.common.perKg})
                  </p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <FreshnessBadge stage={ord.freshnessStageAtOrder} />
                    <UrgencyBadge urgency={ord.urgencyAtOrder} />
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <p className="font-medium text-slate-800">
                    {ord.pickupWindow}
                  </p>
                  {ord.notes && (
                    <p className="mt-0.5 max-w-[200px] truncate text-slate-400">
                      {ord.notes}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3">
                  <OrderStatusBadge status={ord.status} />
                </td>

                {viewerRole === 'farmer' && onUpdateStatus && (
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {ord.status === 'pending_farmer_confirmation' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void onUpdateStatus(ord.id, 'confirmed')}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {t.ordersTable.confirmBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => void onUpdateStatus(ord.id, 'declined')}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            {t.ordersTable.declineBtn}
                          </button>
                        </>
                      )}
                      {ord.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateStatus(ord.id, 'in_transit')
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                        >
                          <Truck className="h-3.5 w-3.5" />
                          {t.ordersTable.transitBtn}
                        </button>
                      )}
                      {ord.status === 'in_transit' && (
                        <button
                          type="button"
                          onClick={() => void onUpdateStatus(ord.id, 'completed')}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          <PackageCheck className="h-3.5 w-3.5" />
                          {t.ordersTable.completeBtn}
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
