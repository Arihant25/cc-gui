// An input with a visible label. Pass multiline for a textarea.
export function Field ({ id, label, multiline, inputRef, ...rest }) {
  const Tag = multiline ? 'textarea' : 'input'
  return (
    <div class="field">
      <label for={id}>{label}</label>
      <Tag id={id} class="input" ref={inputRef} {...rest} />
    </div>
  )
}
