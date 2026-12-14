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
import { Plus, Search, Calendar as CalendarIcon } from 'lucide-react';
import { CreateEventDialog } from '../components/CreateEventDialog';
import { EventDetailsDialog } from '../components/EventDetailsDialog';
import { Event, EventStatus } from '../types';
import { format, parseISO } from 'date-fns';

export function EventsPage() {
  const { currentUser, events, users } = useApp();

  const [showCreateEvent, setShowCreateEvent] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterPriority, setFilterPriority] = useState<string>('all');

  const isSuperAdmin = currentUser?.role === 'super_admin';
  const isEditor = currentUser?.role === 'editor';
  const canCreateEvent = isSuperAdmin || isEditor;

  // FILTER EVENTS
  const filteredEvents = events.filter((event) => {
    const matchesSearch =
      event.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      event.description?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesStatus =
      filterStatus === 'all' || event.status === filterStatus;

    const matchesPriority =
      filterPriority === 'all' || event.priority === filterPriority;

    return matchesSearch && matchesStatus && matchesPriority;
  });

  const getEventTimestamp = (event: Event) => {
    const date = event.date?.split('T')[0];

    if (!date) return 0;

    const time = event.startTime || '00:00';
    const timestamp = new Date(`${date}T${time}`).getTime();

    return Number.isNaN(timestamp) ? 0 : timestamp;
  };

  // ORDER: upcoming this year (soonest first) → past (most recent first)
  // → events in later years (soonest first)
  const now = new Date();
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfNextYear = new Date(now.getFullYear() + 1, 0, 1).getTime();

  const getEventGroup = (time: number) => {
    if (time >= startOfNextYear) return 2;
    if (time >= todayStart) return 0;
    return 1;
  };

  const sortedEvents = [...filteredEvents].sort((a, b) => {
    const timeA = getEventTimestamp(a);
    const timeB = getEventTimestamp(b);
    const groupA = getEventGroup(timeA);
    const groupB = getEventGroup(timeB);

    if (groupA !== groupB) return groupA - groupB;

    // Past events: most recent first. Upcoming/later years: soonest first.
    return groupA === 1 ? timeB - timeA : timeA - timeB;
  });

  const getEventStatusColor = (status: EventStatus) => {
    switch (status) {
      case 'Done':
        return 'bg-green-100 text-green-800';

      case 'In Progress':
        return 'bg-blue-100 text-blue-800';

      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getCategoryColor = (category: string) => {
    switch (category) {
      case 'News':
        return 'bg-blue-100 text-blue-800 border-blue-200';

      case 'Sports':
        return 'bg-green-100 text-green-800 border-green-200';

      case 'Entertainment':
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';

      case 'Politics':
        return 'bg-red-100 text-red-800 border-red-200';

      case 'Business':
        return 'bg-purple-100 text-purple-800 border-purple-200';

      case 'General':
        return 'bg-sky-100 text-sky-800 border-sky-200';

      case 'Public Holiday':
        return 'bg-orange-100 text-orange-800 border-orange-200';

      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const getCreatorName = (userId: string) => {
    return users.find((u) => u.id === userId)?.fullName || 'Unknown';
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <CardTitle className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-blue-600" />
              All Events
            </CardTitle>

            {canCreateEvent && (
              <Button onClick={() => setShowCreateEvent(true)}>
                <Plus className="w-4 h-4 mr-2" />
                Create Event
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* FILTERS */}
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />

              <Input
                placeholder="Search events..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>

            <Select
              value={filterStatus}
              onValueChange={setFilterStatus}
            >
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Status" />
              </SelectTrigger>

              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="Planned">Planned</SelectItem>
                <SelectItem value="In Progress">
                  In Progress
                </SelectItem>
                <SelectItem value="Done">Done</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={filterPriority}
              onValueChange={setFilterPriority}
            >
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>

              <SelectContent>
                <SelectItem value="all">All Priority</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* EVENTS */}
          <div className="space-y-4">
            {sortedEvents.length === 0 ? (
              <div className="text-center py-12 border rounded-lg bg-muted/50">
                <CalendarIcon className="w-12 h-12 text-muted mx-auto mb-4" />

                <p className="text-muted-foreground font-medium">
                  No events found
                </p>

                <p className="text-muted-foreground/60 text-sm">
                  Try adjusting your filters or search term
                </p>
              </div>
            ) : (
              sortedEvents.map((event) => {
                const isSystemHoliday =
                  event.type === 'holiday' &&
                  event.createdBy === 'system';

                const isPast = getEventTimestamp(event) < todayStart;

                return (
                  <div
                    key={event.id}
                    className="flex flex-col md:flex-row md:items-center justify-between p-4 border rounded-lg shadow-sm hover:shadow-md transition-all cursor-pointer bg-card gap-4"
                    onClick={() => setSelectedEvent(event)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <h4 className="font-semibold text-foreground truncate">
                          {event.title}
                        </h4>

                        {!isSystemHoliday &&
                          (event.outputTypes || []).map((type) => (
                            <Badge
                              key={type}
                              variant="outline"
                              className="text-[10px] uppercase"
                            >
                              {type}
                            </Badge>
                          ))}

                        <Badge
                          className={getEventStatusColor(
                            event.status
                          )}
                        >
                          {event.status}
                        </Badge>

                        {isPast && (
                          <Badge variant="secondary" className="bg-muted text-muted-foreground border-border uppercase text-[10px]">
                            Past Event
                          </Badge>
                        )}

                        {event.category && (
                          <Badge
                            variant="outline"
                            className={getCategoryColor(
                              event.category
                            )}
                          >
                            {event.category}
                          </Badge>
                        )}
                      </div>

                      <p className="text-sm text-muted-foreground line-clamp-1 mb-2">
                        {event.description}
                      </p>

                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <CalendarIcon className="w-3 h-3" />

                          {format(
                            parseISO(event.date),
                            'MMMM d, yyyy'
                          )}
                        </span>

                        <span>
                          {event.startTime} - {event.endTime}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 text-xs text-muted-foreground shrink-0">
                      <span>
                        {isSystemHoliday
                          ? 'Source'
                          : 'Created by'}
                      </span>

                      <span className="font-medium text-foreground">
                        {isSystemHoliday
                          ? 'Public Calendar'
                          : getCreatorName(event.createdBy)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {canCreateEvent && (
        <CreateEventDialog
          open={showCreateEvent}
          onOpenChange={setShowCreateEvent}
        />
      )}

      {selectedEvent && (
        <EventDetailsDialog
          event={selectedEvent}
          open={!!selectedEvent}
          onOpenChange={(open) =>
            !open && setSelectedEvent(null)
          }
        />
      )}
    </div>
  );
}