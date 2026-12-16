import { useState } from 'react';

export function QuickAdd({ placeholder, onAdd, maxLength = 150 }: { maxLength?: number; placeholder: string; onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState('');
  return (
    <form className="quickadd" onSubmit={async (e) => {
      e.preventDefault();
      if (title.trim() && (await onAdd(title.trim()))) setTitle('');
    }}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder}
        aria-label={placeholder} maxLength={maxLength} />
      <button type="submit">Add</button>
    </form>
  );
}
