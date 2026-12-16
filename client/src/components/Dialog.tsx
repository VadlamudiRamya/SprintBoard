import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';

/** Modal form on the native <dialog>, which gives focus trapping and Escape for free. */
export function Dialog({ title, error, onClose, onSubmit, onDelete, children, extra }: {
  title: string; error: string; onClose: () => void;
  onSubmit: (data: Record<string, string>) => void; onDelete?: () => void; children: ReactNode; extra?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onSubmit(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
  };
  return (
    <dialog ref={ref} onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{title}</h2>
        {children}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          {onDelete && <button type="button" className="danger" onClick={onDelete}>Delete</button>}
          <span className="spacer" />
          <button type="button" className="ghost" onClick={onClose}>Cancel</button>
          <button type="submit">Save</button>
        </div>
      </form>
      {extra}
    </dialog>
  );
}
