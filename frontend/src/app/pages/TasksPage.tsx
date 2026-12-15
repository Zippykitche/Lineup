import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '../components/ui/tabs';
import { Plus, Search, CalendarDays, CheckCircle2 } from 'lucide-react';
import { CreateTaskDialog } from '../components/CreateTaskDialog';
import { TaskDetailsDialog } from '../components/TaskDetailsDialog';
import { Task, TaskStatus } from '../types';
import { format, parseISO, isValid, differenceInCalendarDays } from 'date-fns';

export function TasksPage() {
  const { currentUser, tasks, users } = useApp();
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'all' | 'mine'>(
    currentUser?.role === 'assignee' ? 'mine' : 'all'
  );

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isEditor = currentUser?.role === 'editor';
  const canCreateTask = isSuperAdmin || isEditor;

  // Handles ISO strings and serialized Firestore timestamps ({ _seconds } / { seconds })
  const getCreatedTime = (task: Task) => {
    const value = task.createdAt as unknown;
    if (!value) return 0;
    if (typeof value === 'object') {
      const ts = value as { _seconds?: number; seconds?: number };
      const seconds = ts._seconds ?? ts.seconds;
      return seconds ? seconds * 1000 : 0;
    }
    const time = new Date(value as string | number).getTime();
    return Number.isNaN(time) ? 0 : time;
  };

  // MOST RECENTLY CREATED TASKS FIRST
  const filteredTasks = [...tasks]
    .sort((a, b) => getCreatedTime(b) - getCreatedTime(a))
    .filter((task) => {
    const isMyTask = task.assigneeIds?.includes(currentUser?.id || '');
    const matchesViewMode = viewMode === 'all' || isMyTask;

    const matchesSearch =
      task.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      task.description?.toLowerCase().includes(searchTerm.toLowerCase());

    // Stored priorities vary in case ("Medium" / "medium")
    const matchesPriority =
      filterPriority === 'all' || (task.priority || '').toLowerCase() === filterPriority;

    return matchesViewMode && matchesSearch && matchesPriority;
  });

  const getPriorityStyle = (priority?: string) => {
    switch ((priority || '').toLowerCase()) {
      case 'urgent':
      case 'high':
        return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900';
      case 'medium':
        return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900';
      default:
        return 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    }
  };

  const formatPriority = (priority?: string) => {
    const p = (priority || 'low').toLowerCase();
    return p.charAt(0).toUpperCase() + p.slice(1);
  };

  const getAssignees = (assigneeIds: string[]) =>
    (assigneeIds || [])
      .map((id) => users.find((u) => u.id === id))
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

  const getInitials = (name: string) =>
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('');

  // Due label with urgency colouring, e.g. "Overdue · Dec 11", "Due today"
  const getDueInfo = (dueDate: string, status: TaskStatus) => {
    const date = dueDate ? parseISO(dueDate) : null;
    if (!date || !isValid(date)) return { label: 'No due date', className: 'text-muted-foreground' };

    const label = format(date, 'MMM d, yyyy');
    if (status === 'Completed') return { label, className: 'text-muted-foreground' };

    const days = differenceInCalendarDays(date, new Date());
    if (days < 0) return { label: `Overdue · ${label}`, className: 'text-red-600 dark:text-red-400 font-medium' };
    if (days === 0) return { label: 'Due today', className: 'text-amber-600 dark:text-amber-400 font-medium' };
    if (days === 1) return { label: 'Due tomorrow', className: 'text-amber-600 dark:text-amber-400' };
    return { label, className: 'text-muted-foreground' };
  };

  const columnAccent: Record<TaskStatus, string> = {
    Pending: 'bg-slate-400',
    'In Progress': 'bg-blue-500',
    Completed: 'bg-emerald-500',
  };

  const groupedTasks = {
    pending: filteredTasks.filter((t) => t.status === 'Pending'),
    inProgress: filteredTasks.filter((t) => t.status === 'In Progress'),
    completed: filteredTasks.filter((t) => t.status === 'Completed'),
  };

  const renderTaskCard = (task: Task, status: TaskStatus) => {
    const due = getDueInfo(task.dueDate, status);
    const assignees = getAssignees(task.assigneeIds);
    const isDone = status === 'Completed';

    return (
      <button
        type="button"
        key={task.id}
        onClick={() => setSelectedTask(task)}
        className="w-full text-left rounded-lg border bg-card p-3.5 shadow-sm transition-all hover:shadow-md hover:border-primary/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <div className="flex items-start justify-between gap-3">
          <h4
            className={`flex items-start gap-1.5 text-sm font-semibold leading-snug line-clamp-2 ${
              isDone ? 'text-muted-foreground' : 'text-foreground'
            }`}
          >
            {isDone && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />}
            {task.title}
          </h4>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${getPriorityStyle(task.priority)}`}
          >
            {formatPriority(task.priority)}
          </span>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span className={`flex items-center gap-1.5 text-xs ${due.className}`}>
            <CalendarDays className="h-3.5 w-3.5" />
            {due.label}
          </span>

          {assignees.length > 0 ? (
            <div className="flex -space-x-2" title={assignees.map((u) => u.fullName).join(', ')}>
              {assignees.slice(0, 3).map((u) => (
                <span
                  key={u.id}
                  className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-primary/15 text-[10px] font-semibold text-primary"
                >
                  {getInitials(u.fullName || '?')}
                </span>
              ))}
              {assignees.length > 3 && (
                <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-muted-foreground">
                  +{assignees.length - 3}
                </span>
              )}
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">Unassigned</span>
          )}
        </div>
      </button>
    );
  };

  const renderColumn = (title: string, items: Task[], status: TaskStatus) => (
    <div className="flex flex-col rounded-xl bg-muted/40 p-3">
      <div className="mb-3 flex items-center gap-2 px-1">
        <span className={`h-2 w-2 rounded-full ${columnAccent[status]}`} />
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs font-medium text-muted-foreground">{items.length}</span>
      </div>

      <div className="space-y-2.5">
        {items.map((task) => renderTaskCard(task, status))}

        {items.length === 0 && (
          <p className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
            No {title.toLowerCase()} tasks
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <CardTitle>Tasks & Deliverables</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {filteredTasks.length} {filteredTasks.length === 1 ? 'task' : 'tasks'}
              </p>
            </div>
            {canCreateTask && (
              <Button onClick={() => setShowCreateTask(true)}>
                <Plus className="w-4 h-4 mr-2" />
                Create Task
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as 'all' | 'mine')}>
              <TabsList>
                <TabsTrigger value="mine">My Tasks</TabsTrigger>
                <TabsTrigger value="all">All Tasks</TabsTrigger>
              </TabsList>
            </Tabs>

            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search tasks..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select value={filterPriority} onValueChange={setFilterPriority}>
              <SelectTrigger className="w-full md:w-40">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All priorities</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {renderColumn('Pending', groupedTasks.pending, 'Pending')}
            {renderColumn('In Progress', groupedTasks.inProgress, 'In Progress')}
            {renderColumn('Completed', groupedTasks.completed, 'Completed')}
          </div>
        </CardContent>
      </Card>

      {canCreateTask && (
        <CreateTaskDialog open={showCreateTask} onOpenChange={setShowCreateTask} />
      )}

      {selectedTask && (
        <TaskDetailsDialog
          task={selectedTask}
          open={!!selectedTask}
          onOpenChange={(open) => !open && setSelectedTask(null)}
        />
      )}
    </div>
  );
}