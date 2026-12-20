import { money, moneyShort } from '../lib/format';
import { daysUntil, isOverdue, stockNameOf } from '../lib/parts';
import { dayText, daysLeft, fineRange, parseDay, RISK_LABEL, STOCK_LABEL } from '../lib/legal';
import type { LegalRule, LegalRules, Part } from '../lib/types';
import { IconBox, IconExternal, IconShield, IconWarn } from './Icons';
import { Modal, Spinner } from './ui';

/** Shown only for high ("Dễ bị phạt") and low ("Ít rủi ro") risk. */
export function RiskBadge({ risk }: { risk: Part['legalRisk'] }) {
  if (risk === 'high')
    return (
      <span className="badge b-high">
        <IconWarn size={12} />
        {RISK_LABEL.high}
      </span>
    );
  if (risk === 'low') return <span className="badge b-low">{RISK_LABEL.low}</span>;
  return null;
}

export function WarrantyBadge({ until }: { until: string | null | undefined }) {
  const d = parseDay(until);
  if (!d) return null;
  const left = daysLeft(d);
  if (left < 0)
    return (
      <span className="badge b-expired" title="Đã hết bảo hành">
        Hết BH {dayText(d)}
      </span>
    );
  return (
    <span className={`badge ${left < 30 ? 'b-soon' : 'b-warranty'}`} title={left < 30 ? `Còn ${left} ngày bảo hành` : undefined}>
      BH đến {dayText(d)}
    </span>
  );
}

/** v1.7: "Về 24/12" for Hàng đang về (warning once the date has passed), "Bán lại 5tr · 01/12/2026" for Đã bán. */
export function StatusBadge({ part }: { part: Part }) {
  if (part.status === 'ordered') {
    const d = parseDay(part.expectedAt);
    if (!d) return null;
    if (isOverdue(part)) {
      const late = -(daysUntil(part.expectedAt) ?? 0);
      return (
        <span className="badge b-overdue" title={`Quá ngày dự kiến ${late} ngày — hỏi lại shop`}>
          <IconWarn size={12} />
          Trễ {late} ngày · hẹn {dayText(d)}
        </span>
      );
    }
    return <span className="badge b-ordered">Dự kiến về {dayText(d)}</span>;
  }
  if (part.status === 'sold' && (part.soldPrice || part.soldAt)) {
    const d = parseDay(part.soldAt);
    return (
      <span className="badge b-sold">
        {part.soldPrice ? `Bán lại ${moneyShort(part.soldPrice)}` : 'Đã bán'}
        {d && ` · ${dayText(d)}`}
      </span>
    );
  }
  return null;
}

export function PartBadges({ part }: { part: Part }) {
  // A sold part is no longer on the bike: no legal-risk badge for it.
  const risk = part.status !== 'sold' && (part.legalRisk === 'high' || part.legalRisk === 'low');
  const status = (part.status === 'ordered' && !!part.expectedAt) || (part.status === 'sold' && (!!part.soldPrice || !!part.soldAt));
  if (!risk && !part.warrantyUntil && !status) return null;
  return (
    <span className="badges">
      <StatusBadge part={part} />
      {risk && <RiskBadge risk={part.legalRisk} />}
      <WarrantyBadge until={part.warrantyUntil} />
    </span>
  );
}

/** Compact one-block rule summary for the note's legal card. */
function RuleLine({ rule }: { rule: LegalRule }) {
  return (
    <div className="rule-line">
      <div className="rule-title">{rule.title}</div>
      <div className="muted xsmall-plus">
        {rule.article} · {rule.who} · <span className="mono">{fineRange(rule, money)}</span>
        {rule.extra && <> · <span className="c-accent">{rule.extra}</span></>}
        {rule.sourceUrl && (
          <>
            {' · '}
            <a className="link" href={rule.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`Nguồn: ${rule.title}`}>
              Nguồn <IconExternal size={11} />
            </a>
          </>
        )}
      </div>
    </div>
  );
}

export function RuleDetail({ rule, highlight }: { rule: LegalRule; highlight?: boolean }) {
  return (
    <div className={`rule${highlight ? ' on' : ''}`}>
      <div className="rule-head">
        <span className={`badge ${rule.risk === 'high' ? 'b-high' : 'b-low'}`}>
          {rule.risk === 'high' && <IconWarn size={12} />}
          {RISK_LABEL[rule.risk]}
        </span>
        <span className="muted xsmall">{rule.article}</span>
      </div>
      <div className="rule-title">{rule.title}</div>
      <dl className="rule-facts">
        <div><dt>Ai bị phạt</dt><dd>{rule.who}</dd></div>
        <div><dt>Mức phạt</dt><dd className="mono">{fineRange(rule, money)}</dd></div>
        {rule.extra && <div><dt>Thêm</dt><dd>{rule.extra}</dd></div>}
      </dl>
      {rule.sourceUrl && (
        <a className="link xsmall rule-src" href={rule.sourceUrl} target="_blank" rel="noopener noreferrer">
          Xem văn bản gốc <IconExternal size={12} />
        </a>
      )}
    </div>
  );
}

function LegalFoot({ rules }: { rules: LegalRules }) {
  const d = parseDay(rules.updatedAt);
  return (
    <p className="legal-foot">
      Nguồn: {rules.source}
      {d && <> · cập nhật {dayText(d)}</>}
      <br />
      <strong>{rules.disclaimer || 'Thông tin tham khảo, không phải tư vấn pháp lý.'}</strong>
    </p>
  );
}

/** All fine rules, the current one highlighted. */
export function RuleSheet({
  open, onClose, rules, currentKey,
}: { open: boolean; onClose: () => void; rules: LegalRules | null; currentKey?: string | null }) {
  const sorted = rules ? [...rules.rules].sort((a, b) => (a.key === currentKey ? -1 : b.key === currentKey ? 1 : 0)) : [];
  return (
    <Modal open={open} onClose={onClose} title="Mức phạt khi độ xe" subtitle="Các lỗi hay gặp khi bị kiểm tra" className="modal-sheet">
      {!rules ? (
        <Spinner />
      ) : (
        <div className="stack gap-m">
          {sorted.map((r) => (
            <RuleDetail key={r.key} rule={r} highlight={r.key === currentKey} />
          ))}
          <LegalFoot rules={rules} />
        </div>
      )}
    </Modal>
  );
}

/** Note detail "Pháp lý" card: only when some part is high/low risk. */
export function LegalCard({
  parts, summary, rules, onOpenPart,
}: {
  parts: Part[];
  summary: { highCount: number; lowCount: number; maxFine: number };
  rules: LegalRules | null;
  onOpenPart: (p: Part) => void;
}) {
  // v1.7: sold parts are off the bike → never a legal risk.
  const affected = parts.filter((p) => p.status !== 'sold' && (p.legalRisk === 'high' || p.legalRisk === 'low'));
  const byRule = new Map<string, Part[]>();
  for (const p of affected) {
    const k = p.legalRuleKey ?? '';
    byRule.set(k, [...(byRule.get(k) ?? []), p]);
  }
  const groups = [...byRule.entries()]
    .map(([k, ps]) => ({ rule: rules?.rules.find((r) => r.key === k) ?? null, parts: ps }))
    .sort((a, b) => (b.rule?.fineMax ?? 0) - (a.rule?.fineMax ?? 0));
  const head =
    summary.highCount > 0
      ? `${summary.highCount} món dễ bị phạt`
      : `${summary.lowCount} món ít rủi ro`;
  return (
    <section className="card legal-card" aria-labelledby="legal-h">
      <div className="card-head">
        <IconShield size={18} className={summary.highCount > 0 ? 'c-accent' : 'muted'} />
        <h3 id="legal-h" className="card-title">PHÁP LÝ</h3>
      </div>
      <p className="legal-sum">
        <strong>{head}</strong>
        {summary.highCount > 0 && summary.lowCount > 0 && <span className="muted"> · {summary.lowCount} món ít rủi ro</span>}
        {summary.maxFine > 0 && (
          <>
            <br />
            <span className="muted">Mức phạt tối đa nếu bị kiểm tra: </span>
            <span className="mono strong c-accent">{money(summary.maxFine)}</span>
          </>
        )}
      </p>
      <div className="legal-groups">
        {groups.map(({ rule, parts: ps }) => (
          <div key={rule?.key ?? ps[0].id} className="legal-group">
            {rule && (
              <span className={`badge ${rule.risk === 'high' ? 'b-high' : 'b-low'} legal-risk`}>
                {rule.risk === 'high' && <IconWarn size={12} />}
                {RISK_LABEL[rule.risk]}
              </span>
            )}
            {rule && <RuleLine rule={rule} />}
            <ul className="legal-parts" aria-label={rule ? `Món dính lỗi: ${rule.title}` : 'Món có rủi ro'}>
              {ps.map((p) => (
                <li key={p.id}>
                  <button type="button" className="btn-link" onClick={() => onOpenPart(p)}>{p.name}</button>
                  {!rule && <RiskBadge risk={p.legalRisk} />}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {rules ? <LegalFoot rules={rules} /> : <p className="legal-foot"><strong>Thông tin tham khảo, không phải tư vấn pháp lý.</strong></p>}
    </section>
  );
}

export function StockCard({ parts, onOpenPart }: { parts: Part[]; onOpenPart: (p: Part) => void }) {
  const list = parts.filter((p) => p.stockPart);
  if (!list.length) return null;
  return (
    <section className="card stock-card" aria-labelledby="stock-h">
      <div className="card-head">
        <IconBox size={18} className="muted" />
        <h3 id="stock-h" className="card-title">ĐỒ ZIN ĐÃ THÁO</h3>
        <span className="muted xsmall">{list.length} món</span>
      </div>
      <ul className="stock-list">
        {list.map((p) => (
          <li key={p.id}>
            <div className="row between gap-s align-center">
              {/* v1.7: the stock part's own name ("Pô zin"), not the new part's name */}
              <button type="button" className="btn-link stock-name" onClick={() => onOpenPart(p)}>
                <span className="stock-line">{stockNameOf(p)}</span>
                <span className="muted small"> · thay bằng {p.name}</span>
              </button>
              <span className={`badge s-${p.stockPart}`}>{STOCK_LABEL[p.stockPart!].replace(' đồ zin', '')}</span>
            </div>
            {p.stockNote && <div className="muted small">{p.stockNote}</div>}
          </li>
        ))}
      </ul>
    </section>
  );
}
