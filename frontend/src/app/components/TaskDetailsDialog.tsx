import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { EditTaskForm } from './EditTaskForm';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { Calendar, User, Trash2 } from 'lucide-react';
import { Task, TaskStatus, TaskPriority } from '../types';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';

interface TaskDetailsDialogProps {
  task: Task;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TaskDetailsDialog({ task, open, onOpenChange }: TaskDetailsDialogProps) {
  const { currentUser, users, events, updateTask, deleteTask } = useApp();
  const [isEditing, setIsEditing] = useState(false);
  const [status, setStatus] = useState<TaskStatus>(task.status);

  // Use robust role checks
  const role = currentUser?.role?.toLowerCase() || '';
  const isSuperAdmin = role === 'super_admin';
  const isEditor = role === 'editor';
  const isAssignee = task.assigneeIds?.includes(currentUser?.id || '');

  const canUpdateStatus = isSuperAdmin || isEditor || isAssignee;
  const canEditTask = isSuperAdmin || isEditor;
  const canDeleteTask = isSuperAdmin || isEditor;

  const assignees = users.filter((user) => task.assigneeIds?.includes(user.id));
  const creator = users.find((user) => user.id === task.createdBy);

  const handleStatusChange = (newStatus: TaskStatus) => {
    if (!canUpdateStatus) {
      toast.error('You do not have permission to update this task');
      return;
    }

    setStatus(newStatus);
    updateTask(task.id, { status: newStatus });
    toast.success('Task status updated');
  };

  const handleDelete = () => {
    if (!canDeleteTask) {
      toast.error('Only Super Admin or Editor can delete tasks');
      return;
    }

    if (confirm('Are you sure you want to delete this task?')) {
      deleteTask(task.id);
      toast.success('Task deleted successfully');
      onOpenChange(false);
    }
  };

  const getStatusColor = (status: TaskStatus) => {
    switch (status) {
      case 'Completed':
        return 'bg-green-100 text-green-800';
      case 'In Progress':
        return 'bg-blue-100 text-blue-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getPriorityColor = (priority: TaskPriority) => {
    switch (priority) {
      case 'High':
        return 'bg-red-100 text-red-800';
      case 'Medium':
        return 'bg-yellow-100 text-yellow-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col w-full overflow-hidden">
        <DialogHeader>
          <DialogTitle className="text-xl truncate">{task.title}</DialogTitle>
          <DialogDescription>Task details and status</DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto flex-1 pr-2 min-w-0">
          {isEditing ? (
            <EditTaskForm
              task={task}
              onClose={() => setIsEditing(false)}
              onSave={() => {
                setIsEditing(false);
                onOpenChange(false);
              }}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={getStatusColor(status)}>{status}</Badge>
                <Badge className={getPriorityColor(task.priority)}>{task.priority} Priority</Badge>
              </div>

              <div className="flex items-center gap-2 text-gray-700 dark:text-gray-300">
                <Calendar className="w-5 h-5" />
                <span>Due: {format(parseISO(task.dueDate), 'EEEE, MMMM d, yyyy')}</span>
              </div>

              {task.description && (
                <div className="pt-2">
                  <h4 className="font-medium mb-2">Description</h4>
                  <p className="text-gray-700 dark:text-gray-300">{task.description}</p>
                </div>
              )}

              {task.eventId && (
                <div className="pt-2">
                  <h4 className="font-medium mb-2">Linked Event</h4>
                  {(() => {
                    const linkedEvent = events.find(e => e.id === task.eventId);
                    const today = format(new Date(), 'yyyy-MM-dd');
                    const isPast = linkedEvent && linkedEvent.date < today;

                    return linkedEvent ? (
                      <div className="border rounded-lg p-3 bg-blue-50 dark:bg-blue-900/20 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-medium text-blue-900 dark:text-blue-100 truncate">{linkedEvent.title}</div>
                          {isPast && (
                            <Badge variant="secondary" className="bg-gray-200 text-gray-700 text-[10px]">
                              Past Event
                            </Badge>
                          )}
                        </div>
                        <div className="text-sm text-blue-700 dark:text-blue-300 mt-1 break-words">
                          {format(parseISO(linkedEvent.date), 'MMM d, yyyy')} • {linkedEvent.startTime} - {linkedEvent.endTime}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {(linkedEvent.outputTypes || []).map((type) => (
                            <Badge key={type} variant="outline" className="text-xs">
                              {type}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm text-gray-500">Event not found</div>
                    );
                  })()}
                </div>
              )}

              {assignees && assignees.length > 0 && (
                <div className="pt-2">
                  <h4 className="font-medium mb-3 flex items-center gap-2">
                    <User className="w-5 h-5" />
                    Assigned To ({assignees.length})
                  </h4>
                  <div className="space-y-2">
                    {assignees.map((assignee) => {
                      // Get assignee's other events (excluding the linked event if any)
                      const assigneeEvents = events.filter(e => 
                        e.attendeeIds.includes(assignee.id) && 
                        e.id !== task.eventId &&
                        new Date(e.date) >= new Date() // Only future events
                      ).slice(0, 3); // Limit to 3 events

                      return (
                        <div key={assignee.id} className="border rounded-lg p-3 min-w-0 bg-card">
                          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-2">
                            <div className="w-8 h-8 bg-blue-100 dark:bg-blue-900/50 rounded-full flex items-center justify-center flex-shrink-0">
                              <User className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="font-medium truncate">{assignee.fullName}</p>
                              <p className="text-sm text-gray-600 dark:text-gray-400 truncate">{assignee.workEmail}</p>
                            </div>
                            <Badge variant="outline" className="capitalize flex-shrink-0">
                              {assignee.role.replace('_', ' ')}
                            </Badge>
                          </div>
                          
                          {assigneeEvents.length > 0 && (
                            <div className="mt-3 pt-3 border-t">
                              <p className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Upcoming Events:</p>
                              <div className="space-y-1">
                                {assigneeEvents.map((event) => (
                                  <div key={event.id} className="text-xs text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800 rounded px-2 py-1">
                                    <span className="font-medium">{event.title}</span>
                                    <span className="ml-2">
                                      {format(parseISO(event.date), 'MMM d')} • {event.startTime}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {creator && (
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  {isAssignee ? 'Assigned by' : 'Created by'}: {creator.fullName}
                </div>
              )}

              {canUpdateStatus && (
                <div className="pt-4 border-t min-w-0">
                  <h4 className="font-medium mb-2">Update Status</h4>
                  <span className="text-xs text-gray-500 mb-2 block italic">
                    {isAssignee && !isSuperAdmin && !isEditor 
                      ? "As an assignee, you can only update task status." 
                      : "Admins and Editors can update all task details."}
                  </span>
                  <Select value={status} onValueChange={(v) => handleStatusChange(v as TaskStatus)}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Pending">Pending</SelectItem>
                      <SelectItem value="In Progress">In Progress</SelectItem>
                      <SelectItem value="Completed">Completed</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="sticky bottom-0 bg-white dark:bg-background flex flex-wrap justify-end gap-2 pt-4 border-t">
                {canEditTask && (
                  <Button variant="outline" onClick={() => setIsEditing(true)}>
                    Edit Task
                  </Button>
                )}
                {canDeleteTask && (
                  <Button variant="destructive" onClick={handleDelete}>
                    <Trash2 className="w-4 h-4 mr-2" />
                    Delete Task
                  </Button>
                )}
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
              </div>
            </div>
          )}
       </div>
      </DialogContent>
    </Dialog>
  );
}