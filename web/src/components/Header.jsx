import { Button } from './Button.jsx'

export function Header ({ title, sub, onBack, backLabel = 'Back', children }) {
  return (
    <header class={'header' + (onBack ? ' has-back' : '')}>
      {onBack && <Button kind="quiet" icon="back" iconOnly onClick={onBack} aria-label={backLabel} />}
      <div class="header-title">
        <h1>{title}</h1>
        {sub && <div class="meta">{sub}</div>}
      </div>
      <div class="header-actions">{children}</div>
    </header>
  )
}
