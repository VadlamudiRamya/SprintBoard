import { PRIORITIES, type Member, type Task } from '../api.ts';
import { Options } from './Editors.tsx';

export interface Filter { text: string; assignee: string; priority: string; due: string; sprintOnly: boolean }
export const noFilter: Filter = { text: '', assignee: '', priority: '', due: '', sprintOnly: false };
export const isFiltering = (f: Filter) => !!(f.text || f.assignee || f.priority || f.due || f.sprintOnly);

export function matches(t: Task, f: Filter, today = new Date().toISOString().slice(0, 10)) {
  const q = f.text.trim().toLowerCase();
  if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
  if (f.assignee && String(t.assigneeId) !== f.assignee) return false;
  if (f.priority && t.priority !== f.priority) return false;
  if (f.due === 'overdue' && !(t.dueDate && t.dueDate < today && t.status !== 'done')) return false;
  if (f.due === 'soon') {
    const week = new Date(Date.parse(today) + 7 * 86_400_000).toISOString().slice(0, 10);
    if (!(t.dueDate && t.dueDate >= today && t.dueDate <= week && t.status !== 'done')) return false;
  }
  return true;
}

export function Filters({ value, onChange, members, showSprintToggle = false }: {
  value: Filter; onChange: (f: Filter) => void; members: Member[]; showSprintToggle?: boolean;
}) {
  return (
    <div className="filters">
      <input type="search" placeholder="Search tasks" aria-label="Search tasks" value={value.text}
        onChange={(e) => onChange({ ...value, text: e.target.value })} />
      <select aria-label="Assignee" value={value.assignee} onChange={(e) => onChange({ ...value, assignee: e.target.value })}>
        <option value="">Everyone</option>
        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <select aria-label="Priority" value={value.priority} onChange={(e) => onChange({ ...value, priority: e.target.value })}>
        <option value="">Any priority</option>
        <Options values={PRIORITIES} />
      </select>
      <select aria-label="Due date" value={value.due} onChange={(e) => onChange({ ...value, due: e.target.value })}>
        <option value="">Any due date</option>
        <option value="overdue">Overdue</option>
        <option value="soon">Due within 7 days</option>
      </select>
      {showSprintToggle && (
        <label className="chip-toggle">
          <input type="checkbox" checked={value.sprintOnly}
            onChange={(e) => onChange({ ...value, sprintOnly: e.target.checked })} />
          Active sprint only
        </label>
      )}
    </div>
  );
}
