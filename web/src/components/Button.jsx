export function Button ({ kind = 'plain', small, block, class: cls = '', type = 'button', ...rest }) {
  const c = ['btn', 'btn-' + kind, small && 'btn-small', block && 'btn-block', cls].filter(Boolean).join(' ')
  return <button type={type} class={c} {...rest} />
}
