import { api, label, PRIORITIES, STORY_STATUSES, TASK_STATUSES, type Member, type Story, type Task } from '../api.ts';
import { useAction } from '../hooks.ts';
import { Comments } from './Comments.tsx';
import { Dialog } from './Dialog.tsx';

export const Options = ({ values }: { values: string[] }) =>
  <>{values.map((v) => <option key={v} value={v}>{label(v)}</option>)}</>;

interface Props { onClose: () => void; onSaved: () => unknown }

function useEditor({ onClose, onSaved }: Props) {
  const { run, error } = useAction(onSaved);
  return { error, save: async (fn: () => Promise<unknown>) => { if (await run(fn)) onClose(); } };
}

export function StoryEditor({ story, ...props }: Props & { story: Story }) {
  const { error, save } = useEditor(props);
  return (
    <Dialog title="Edit user story" error={error} onClose={props.onClose}
      onSubmit={(f) => save(() => api('PATCH', `/stories/${story.id}`, {
        version: story.version, title: f.title, description: f.description, status: f.status,
        priority: f.priority, storyPoints: f.storyPoints === '' ? null : Number(f.storyPoints),
      }))}
      onDelete={() => confirm('Delete this story and all its tasks?') && save(() => api('DELETE', `/stories/${story.id}`))}>
      <label>Title<input name="title" defaultValue={story.title} required maxLength={150} /></label>
      <label>Description<textarea name="description" defaultValue={story.description} rows={4} maxLength={5000} /></label>
      <div className="row">
        <label>Status<select name="status" defaultValue={story.status}><Options values={STORY_STATUSES} /></select></label>
        <label>Priority<select name="priority" defaultValue={story.priority}><Options values={PRIORITIES} /></select></label>
        <label>Points<input name="storyPoints" type="number" min={0} max={100} defaultValue={story.storyPoints ?? ''} /></label>
      </div>
    </Dialog>
  );
}

export function TaskEditor({ task, stories, members, meId, isOwner, ...props }: Props & {
  task: Task; stories: Story[]; members: Member[]; meId?: number; isOwner?: boolean;
}) {
  const { error, save } = useEditor(props);
  return (
    <Dialog title="Edit task" error={error} onClose={props.onClose} extra={<Comments taskId={task.id} meId={meId} isOwner={isOwner} />}
      onSubmit={(f) => save(async () => {
        await api('PATCH', `/tasks/${task.id}`, {
          version: task.version, title: f.title, description: f.description, status: f.status, priority: f.priority,
          assigneeId: f.assigneeId ? Number(f.assigneeId) : null, dueDate: f.dueDate || null,
        });
        if (Number(f.storyId) !== task.storyId) {
          await api('POST', `/tasks/${task.id}/move`, { storyId: Number(f.storyId), position: 9999 });
        }
      })}
      onDelete={() => confirm('Delete this task?') && save(() => api('DELETE', `/tasks/${task.id}`))}>
      <label>Title<input name="title" defaultValue={task.title} required maxLength={150} /></label>
      <label>Description<textarea name="description" defaultValue={task.description} rows={3} maxLength={5000} /></label>
      <label>User story
        <select name="storyId" defaultValue={task.storyId}>
          {stories.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
      </label>
      <div className="row">
        <label>Status<select name="status" defaultValue={task.status}><Options values={TASK_STATUSES} /></select></label>
        <label>Priority<select name="priority" defaultValue={task.priority}><Options values={PRIORITIES} /></select></label>
      </div>
      <div className="row">
        <label>Assignee
          <select name="assigneeId" defaultValue={task.assigneeId ?? ''}>
            <option value="">Unassigned</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <label>Due date<input name="dueDate" type="date" defaultValue={task.dueDate ?? ''} /></label>
      </div>
    </Dialog>
  );
}
