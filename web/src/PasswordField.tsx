import { useId, useState, type ReactNode } from 'react';

export function PasswordField({ name = 'password', label = 'Password', isNew = false, focus = false, note }: { name?: string; label?: string; isNew?: boolean; focus?: boolean; note?: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <>
      <label>{label}<input name={name} type={visible ? 'text' : 'password'} autoComplete={isNew ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} minLength={isNew ? 8 : undefined} required autoFocus={focus} aria-describedby={isNew ? id : undefined} /></label>
      {isNew && <p id={id} className="small">At least 8 characters. {note}</p>}
      <label className="check"><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />Show password</label>
    </>
  );
}
