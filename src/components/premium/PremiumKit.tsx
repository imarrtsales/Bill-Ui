import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import k from './PremiumKit.module.css';

/**
 * Premium kit for the overview pages: a royal header band, figure cards and register tiles.
 * Put `premiumKit` on the page wrapper so the tones resolve.
 */
export const premiumKit = k.kit;

export type PremiumTone = 'royal' | 'green' | 'gold' | 'red' | 'violet' | 'cyan' | 'slate';

export type HeroFact = { icon?: LucideIcon; label: string; value?: ReactNode };

/** The royal band at the top of an overview page: icon, title, a line of facts and the page actions. */
export function PremiumHero({ icon: Icon, eyebrow, title, subtitle, actions, facts, children }: {
  icon: LucideIcon;
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  facts?: HeroFact[];
  children?: ReactNode;
}) {
  return (
    // bg-blue-700 keeps the band's text white (text-black.css); the module paints it royal.
    <header className={`bg-blue-700 ${k.hero}`}>
      <span className={k.heroDecor} aria-hidden="true"><span className={k.heroArt}><Icon size={190} strokeWidth={1.1} /></span></span>
      <div className={k.heroMain}>
        <span className={k.heroIcon} aria-hidden="true"><Icon size={26} /></span>
        <div className={k.heroText}>
          {eyebrow && <p className={k.eyebrow}>{eyebrow}</p>}
          <h1>{title}</h1>
          {subtitle && <p className={k.heroSubtitle}>{subtitle}</p>}
        </div>
        {actions && <div className={k.heroActions}>{actions}</div>}
      </div>
      {facts && facts.length > 0 && (
        <ul className={k.facts} aria-label="At a glance">
          {facts.map(({ icon: FactIcon, label, value }) => (
            <li key={label} className={k.fact}>
              {FactIcon && <FactIcon size={14} aria-hidden="true" />}
              <span>{label}</span>
              {value !== undefined && <b>{value}</b>}
            </li>
          ))}
        </ul>
      )}
      {children && <div className={k.heroExtra}>{children}</div>}
    </header>
  );
}

/** A translucent button for the band (the main action stays the yellow `btn-primary`). */
export function HeroButton({ icon: Icon, label, iconOnly, spin, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; iconOnly?: boolean; spin?: boolean }) {
  return (
    <button type="button" className={`${k.heroButton} ${iconOnly ? k.heroIconButton : ''} ${className}`} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined} {...rest}>
      <Icon size={16} className={spin ? 'animate-spin' : undefined} aria-hidden="true" />
      {!iconOnly && label}
    </button>
  );
}

export function HeroLink({ href, icon: Icon, label }: { href: string; icon: LucideIcon; label: string }) {
  return (
    <Link href={href} className={k.heroButton}>
      <Icon size={16} aria-hidden="true" /> {label}
    </Link>
  );
}

export function StatGrid({ label, children }: { label: string; children: ReactNode }) {
  return <dl className={k.stats} aria-label={label}>{children}</dl>;
}

/**
 * One figure card. With `onToggle` its label becomes a button covering the card, for figures that filter.
 * `metric` is written to data-metric for tests and analytics.
 */
export function StatCard({ tone, icon: Icon, label, value, note, extra, metric, onToggle, active, toggleTitle }: {
  tone: PremiumTone;
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  note?: ReactNode;
  extra?: ReactNode;
  metric?: string;
  onToggle?: () => void;
  active?: boolean;
  toggleTitle?: string;
}) {
  return (
    <div className={k.stat} data-tone={tone} data-active={active || undefined}>
      <div className={k.statHead}>
        <span className={k.statIcon} aria-hidden="true"><Icon size={20} /></span>
        <dt>
          {onToggle ? (
            <button type="button" className={k.statToggle} aria-pressed={Boolean(active)} onClick={onToggle} title={toggleTitle}>{label}</button>
          ) : label}
        </dt>
      </div>
      <dd data-metric={metric}>{value}</dd>
      {note !== undefined && <span className={k.statNote}>{note}</span>}
      {extra && <div className={k.statExtra}>{extra}</div>}
    </div>
  );
}

/** A small tone pill for figure notes, e.g. a change against last month. */
export function StatPill({ children, title }: { children: ReactNode; title?: string }) {
  return <span className={k.pill} title={title}>{children}</span>;
}

/** A thin bar filled to `percent` in the card's tone. */
export function StatMeter({ percent, label }: { percent: number; label: string }) {
  return <span className={k.meter} role="img" aria-label={label}><span style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} /></span>;
}

export type TileItem = { key: string; href: string; tone: PremiumTone; icon: LucideIcon; title: string; stat: ReactNode; note?: ReactNode; detail?: ReactNode; description?: string };

/** A panel of register tiles: each tile opens a register and shows its live count. */
export function TilePanel({ id, title, subtitle, items, label }: { id: string; title: string; subtitle?: string; items: TileItem[]; label: string }) {
  return (
    <section className={k.tilesPanel} aria-labelledby={`${id}-heading`}>
      <div className={k.tilesHead}>
        <h2 id={`${id}-heading`}>{title} <span className={k.count}>{items.length}</span></h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <nav className={k.tiles} aria-label={label} data-cols={items.length <= 7 ? items.length : undefined} style={{ '--cols': items.length } as CSSProperties}>
        {items.map(({ key, href, tone, icon: Icon, title: tileTitle, stat, note, detail, description }) => (
          <Link key={key} href={href} className={k.tile} data-tone={tone} title={description}>
            <span className={k.tileTop}>
              <span className={k.tileIcon} aria-hidden="true"><Icon size={21} /></span>
              <span className={k.tileArrow} aria-hidden="true"><ArrowRight size={14} /></span>
            </span>
            <span className={k.tileText}>
              <strong>{tileTitle}</strong>
              <small><b>{stat}</b>{note ? <> {note}</> : null}</small>
              {detail && <small className={k.tileDetail}>{detail}</small>}
            </span>
          </Link>
        ))}
      </nav>
    </section>
  );
}
