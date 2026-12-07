import { useEffect, useState } from 'react';
import {
  RefreshCw, Wallet, Truck, Clock, HandCoins, AlertTriangle, ChevronRight,
} from 'lucide-react';
import { api } from '../api.js';
import Banner from '../components/Banner.jsx';
import { rupiah, qty, longDate, shortDate } from '../utils/format.js';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function dayLabel(dateStr) {
  const [, m, d] = dateStr.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
}

// Angka besar di sumbu/kartu: 1.250.000 -> "1,25 jt", 980.000 -> "980 rb".
function compactRupiah(value) {
  const n = Number(value || 0);
  if (n >= 1e9) return `Rp${(n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 })} M`;
  if (n >= 1e6) return `Rp${(n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 2 })} jt`;
  if (n >= 1e3) return `Rp${(n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  return `Rp${n.toLocaleString('id-ID')}`;
}

// Batas atas sumbu yang "bulat" (1, 2, 2.5, 5 x 10^n) supaya garis bantu
// jatuh di angka yang enak dibaca.
function niceMax(value) {
  if (value <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (value <= step * exp) return step * exp;
  }
  return 10 * exp;
}

function StatTile({ label, value, sub, note }) {
  return (
    <div className="card dash-stat">
      <div className="dash-stat-label">{label}</div>
      <div className="dash-stat-value">{value}</div>
      {sub && <div className="dash-stat-sub">{sub}</div>}
      {note && <div className="dash-stat-note"><AlertTriangle size={13} /> {note}</div>}
    </div>
  );
}

function ActionTile({ icon: Icon, label, count, detail, onClick, tone }) {
  const empty = count === 0;
  return (
    <button
      type="button"
      className={`card dash-action${empty ? ' is-empty' : ''}${tone ? ` tone-${tone}` : ''}`}
      onClick={onClick}
      disabled={!onClick}
    >
      <span className="dash-action-icon"><Icon size={18} /></span>
      <span className="dash-action-body">
        <span className="dash-action-label">{label}</span>
        <span className="dash-action-count">{count}</span>
        <span className="dash-action-detail">{detail}</span>
      </span>
      {onClick && <ChevronRight size={16} className="dash-action-chevron" />}
    </button>
  );
}

function DailyOmzetChart({ days }) {
  const [hover, setHover] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const values = days.map((d) => Number(d.omzet));
  const total = values.reduce((a, b) => a + b, 0);
  const max = niceMax(Math.max(...values, 0));
  const ticks = [max, max / 2, 0];

  return (
    <div className="card dash-panel">
      <div className="dash-panel-head">
        <div>
          <h3>Omzet harian</h3>
          <div className="dash-muted">{days.length} hari terakhir · total {rupiah(total)}</div>
        </div>
        <button type="button" className="btn-secondary dash-small-btn" onClick={() => setShowTable((v) => !v)}>
          {showTable ? 'Lihat grafik' : 'Lihat tabel'}
        </button>
      </div>

      {showTable ? (
        <div className="dash-table-wrap">
          <table className="dash-table">
            <thead><tr><th>Tanggal</th><th className="num">Invoice</th><th className="num">Omzet</th></tr></thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.date}>
                  <td>{shortDate(d.date)}</td>
                  <td className="num">{d.invoiceCount}</td>
                  <td className="num">{rupiah(d.omzet)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : total === 0 ? (
        <div className="dash-empty">Belum ada invoice dalam {days.length} hari terakhir.</div>
      ) : (
        <div className="dash-chart">
          <div className="dash-chart-yaxis">
            {ticks.map((t) => <span key={t}>{compactRupiah(t)}</span>)}
          </div>
          <div className="dash-chart-plot" onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <div key={t} className="dash-chart-grid" style={{ bottom: `${(t / max) * 100}%` }} />
            ))}
            <div className="dash-chart-bars">
              {days.map((d, i) => {
                const v = Number(d.omzet);
                return (
                  <div
                    key={d.date}
                    className={`dash-bar-slot${hover === i ? ' is-hover' : ''}`}
                    onMouseEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(null)}
                    tabIndex={0}
                    aria-label={`${dayLabel(d.date)}: ${rupiah(d.omzet)}, ${d.invoiceCount} invoice`}
                  >
                    {v > 0 && <div className="dash-bar" style={{ height: `${(v / max) * 100}%` }} />}
                  </div>
                );
              })}
            </div>
            {hover !== null && (
              <div
                className="dash-tooltip"
                style={{
                  left: `${((hover + 0.5) / days.length) * 100}%`,
                  transform: `translateX(${hover < days.length / 4 ? '-10%' : hover > (days.length * 3) / 4 ? '-90%' : '-50%'})`,
                }}
              >
                <strong>{dayLabel(days[hover].date)}</strong>
                <span>{rupiah(days[hover].omzet)}</span>
                <span className="dash-muted">{days[hover].invoiceCount} invoice</span>
              </div>
            )}
          </div>
          <div className="dash-chart-xaxis">
            {days.map((d, i) => (
              <span key={d.date}>{i % 7 === 0 || i === days.length - 1 ? dayLabel(d.date) : ''}</span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function RankList({ title, subtitle, rows, empty, renderRow }) {
  return (
    <div className="card dash-panel">
      <div className="dash-panel-head">
        <div>
          <h3>{title}</h3>
          {subtitle && <div className="dash-muted">{subtitle}</div>}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="dash-empty">{empty}</div>
      ) : (
        <ol className="dash-rank">{rows.map(renderRow)}</ol>
      )}
    </div>
  );
}

// Dashboard — halaman pertama admin panel. Read-only; semua angka dari satu
// endpoint (GET /admin/reports/dashboard, izin reports.view).
export default function DashboardScreen({ canOpen, onOpenOrders, onOpenCustomer, onGoTo }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  function load() {
    setLoading(true);
    setError(null);
    api.getDashboard()
      .then((d) => setData(d.dashboard))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  if (!data) {
    return (
      <div>
        <h2>Dashboard</h2>
        <Banner type="error" message={error} onClose={() => setError(null)} />
        {!error && <p className="dash-muted">Memuat...</p>}
      </div>
    );
  }

  const { sales, actions, lowStock, payables, memberBv } = data;
  const fmtBv = (v) => Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });
  const monthName = longDate(sales.month.startDate).split(' ').slice(1).join(' ');
  const pendingIndent = Number(sales.month.pendingIndentValue) > 0;

  return (
    <div className="dash">
      <div className="dash-head">
        <div>
          <h2 style={{ margin: 0 }}>Dashboard</h2>
          <div className="dash-muted">{longDate(data.today)}</div>
        </div>
        <button type="button" className="btn-secondary dash-small-btn" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'dash-spin' : ''} /> Muat ulang
        </button>
      </div>
      <Banner type="error" message={error} onClose={() => setError(null)} />

      <div className="dash-grid dash-grid-4">
        <StatTile
          label="Omzet hari ini"
          value={rupiah(sales.today.omzet)}
          sub={`${sales.today.invoiceCount} invoice`}
        />
        <StatTile
          label={`Omzet ${monthName}`}
          value={rupiah(sales.month.omzet)}
          sub={`${sales.month.invoiceCount} invoice · bulan lalu ${compactRupiah(sales.lastMonth.omzet)}`}
        />
        <StatTile
          label={`Laba kotor ${monthName}`}
          value={rupiah(sales.month.grossProfit)}
          sub="Omzet dikurangi HPP & biaya bonus"
          note={pendingIndent ? `Sementara — HPP barang indent (nilai jual ${compactRupiah(sales.month.pendingIndentValue)}) belum dihitung` : null}
        />
        <StatTile
          label={`Poin BV ${monthName}`}
          value={Number(sales.month.bv).toLocaleString('id-ID', { maximumFractionDigits: 2 })}
          sub={`Bulan lalu ${Number(sales.lastMonth.bv).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`}
        />
      </div>

      {memberBv && memberBv.length > 0 && (
        <>
          <h3 className="dash-section-title">BV pembelian {monthName} — atas nama owner</h3>
          <div className={`dash-grid ${memberBv.length >= 4 ? 'dash-grid-4' : memberBv.length === 3 ? 'dash-grid-3' : 'dash-grid-2'}`}>
            {memberBv.map((m) => {
              const target = m.monthlyTarget === null ? null : Number(m.monthlyTarget);
              const short = target === null ? null : target - Number(m.bv);
              return (
                <StatTile
                  key={m.memberId}
                  label={m.name}
                  value={`${fmtBv(m.bv)} BV`}
                  sub={target === null
                    ? `${m.purchaseCount} nota pembelian`
                    : short <= 0 ? `Target ${fmtBv(target)} tercapai ✓` : `Target ${fmtBv(target)} · kurang ${fmtBv(short)}`}
                />
              );
            })}
          </div>
        </>
      )}

      <h3 className="dash-section-title">Perlu tindakan</h3>
      <div className={`dash-grid ${payables ? 'dash-grid-4' : 'dash-grid-3'}`}>
        <ActionTile
          icon={Wallet}
          label="Belum lunas"
          count={actions.unpaid.count}
          tone={actions.unpaid.overdueCount > 0 ? 'warn' : null}
          detail={
            actions.unpaid.count === 0
              ? 'Semua invoice lunas'
              : `Piutang ${rupiah(actions.unpaid.outstanding)}${actions.unpaid.overdueCount > 0 ? ` · ${actions.unpaid.overdueCount} lewat jatuh tempo` : ''}`
          }
          onClick={canOpen('orders') ? () => onOpenOrders('outstanding') : null}
        />
        <ActionTile
          icon={Truck}
          label="Belum dikirim"
          count={actions.toShip.count}
          detail={actions.toShip.count === 0 ? 'Semua pesanan sudah dikirim' : `${actions.toShip.paidCount} sudah lunas, siap kirim`}
          onClick={canOpen('orders') ? () => onOpenOrders('toShip') : null}
        />
        <ActionTile
          icon={Clock}
          label="Pesanan indent"
          count={actions.indent.orderCount}
          detail={
            actions.indent.orderCount === 0
              ? 'Tidak ada indent'
              : actions.indent.readyProductCount > 0
                ? `${actions.indent.readyProductCount} produk stoknya sudah cukup`
                : 'Stok belum cukup'
          }
          onClick={canOpen('orders') ? () => onOpenOrders('indent') : null}
        />
        {payables && (
          <ActionTile
            icon={HandCoins}
            label="Utang supplier"
            count={payables.openCount}
            detail={
              payables.openCount === 0
                ? 'Tidak ada utang'
                : `${rupiah(payables.totalNet)}${payables.nearestDue ? ` · jatuh tempo terdekat ${shortDate(payables.nearestDue)}` : ''}`
            }
            onClick={canOpen('supplierPayables') ? () => onGoTo('supplierPayables') : null}
          />
        )}
      </div>

      <DailyOmzetChart days={data.dailySeries} />

      <div className="dash-grid dash-grid-2">
        <RankList
          title="Produk terlaris"
          subtitle={`${monthName}, menurut nilai penjualan (tanpa bonus)`}
          rows={data.topProducts}
          empty="Belum ada penjualan bulan ini."
          renderRow={(p) => (
            <li key={p.productId}>
              <span className="dash-rank-name">{p.productName}</span>
              <span className="dash-rank-meta">{qty(p.qtyBase)} {p.baseUnitName}</span>
              <span className="dash-rank-value">{rupiah(p.goodsValue)}</span>
            </li>
          )}
        />
        <RankList
          title="Pelanggan teratas"
          subtitle={`${monthName}, menurut omzet`}
          rows={data.topCustomers}
          empty="Belum ada penjualan bulan ini."
          renderRow={(c) => (
            <li key={c.customerId || c.customerName}>
              {c.customerId && canOpen('customers') ? (
                <button type="button" className="dash-link dash-rank-name" onClick={() => onOpenCustomer(c.customerId)}>
                  {c.customerName}
                </button>
              ) : (
                <span className="dash-rank-name">{c.customerName || '-'}</span>
              )}
              <span className="dash-rank-meta">{[c.customerCity, `${c.invoiceCount} invoice`].filter(Boolean).join(' · ')}</span>
              <span className="dash-rank-value">{rupiah(c.omzet)}</span>
            </li>
          )}
        />
      </div>

      <div className="dash-grid dash-grid-2">
        <div className="card dash-panel">
          <div className="dash-panel-head">
            <div>
              <h3>{lowStock.belowMinCount > 0 ? 'Perlu beli lagi' : 'Stok paling sedikit'}</h3>
              <div className="dash-muted">
                {[
                  lowStock.belowMinCount > 0 ? `${lowStock.belowMinCount} produk di bawah stok minimum` : null,
                  lowStock.outOfStockCount > 0 ? `${lowStock.outOfStockCount} produk habis` : 'Tidak ada produk yang habis',
                ].filter(Boolean).join(' · ')}
                {lowStock.monitoredCount === 0 && ' · atur stok minimum di halaman Produk'}
              </div>
            </div>
            {canOpen('stock') && (
              <button type="button" className="btn-secondary dash-small-btn" onClick={() => onGoTo('stock')}>Lihat stok</button>
            )}
          </div>
          {lowStock.products.length === 0 ? (
            <div className="dash-empty">Belum ada produk.</div>
          ) : (
            <ul className="dash-list">
              {lowStock.products.map((p) => {
                const out = Number(p.stockQty) <= 0;
                return (
                  <li key={p.productId}>
                    <span className="dash-rank-name">{p.productName}</span>
                    {p.minStock !== null && <span className="dash-rank-meta">min {qty(p.minStock)}</span>}
                    <span className={`status-pill ${out ? 'dash-pill-out' : p.belowMin || p.minStock === null ? 'dash-pill-low' : 'dash-pill-ok'}`}>
                      {out ? 'Habis' : `${qty(p.stockQty)} ${p.baseUnitName}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card dash-panel">
          <div className="dash-panel-head">
            <div>
              <h3>Kebutuhan indent</h3>
              <div className="dash-muted">Total qty semua pesanan indent vs stok sekarang</div>
            </div>
          </div>
          {actions.indent.products.length === 0 ? (
            <div className="dash-empty">Tidak ada pesanan indent.</div>
          ) : (
            <ul className="dash-list">
              {actions.indent.products.map((p) => (
                <li key={p.productId}>
                  <span className="dash-rank-name">{p.productName}</span>
                  <span className="dash-rank-meta">
                    butuh {qty(p.demandQty)} · stok {qty(p.stockQty)} {p.baseUnitName}
                  </span>
                  <span className={`status-pill ${p.ready ? 'dash-pill-ok' : 'dash-pill-low'}`}>
                    {p.ready ? '✓ Cukup' : 'Kurang'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
