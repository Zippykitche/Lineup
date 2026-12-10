import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";
import { User, Event, Task, Notification } from "../types";
import { api } from "../../api";
import { toAppError } from "../../api/errorUtils";

interface AppContextType {
  currentUser: User | null;
  users: User[];
  events: Event[];
  tasks: Task[];
  notifications: Notification[];
  isLoading: boolean;
  login: (email: string, password?: string) => Promise<boolean>;
  logout: () => void;
  register: (user: Partial<User> & { password?: string }) => Promise<boolean>;
  forgotPassword: (email: string) => Promise<boolean>;
  suspendUser: (uid: string) => Promise<boolean>;
  unsuspendUser: (uid: string) => Promise<boolean>;
  deleteUser: (uid: string) => Promise<boolean>;
  updateUserRole: (uid: string, role: string) => Promise<boolean>;
  addEvent: (event: Omit<Event, "id">) => Promise<void>;
  updateEvent: (id: string, event: Partial<Event>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  addTask: (task: Omit<Task, "id">) => Promise<void>;
  updateTask: (id: string, task: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  markNotificationAsRead: (id: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;
  refreshData: () => Promise<void>;
}

const normalizeDate = (val: string | undefined) => (val || '').split('T')[0];
const padTime = (t: string | undefined) => {
  if (!t) return '00:00';
  // Handle cases where time might be '9:00' instead of '09:00'
  if (t.length === 4 && t.includes(':')) return '0' + t;
  // Ensure consistent length for sorting, e.g., '9:00' -> '09:00'
  if (t.length === 5 && t.includes(':')) return t;
  // Fallback for unexpected formats, treat as start of day
  return '00:00';
};

const AppContext = createContext<AppContextType | undefined>(undefined);

export function AppProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const refreshData = async () => {
    if (!currentUser) return;
    
    setIsLoading(true);
    try {
      // Use Promise.allSettled to ensure one failure doesn't block other data
      const results = await Promise.allSettled([
        api.getUsers(),
        api.getEvents(),
        api.getPublicEvents(),
        currentUser.role === 'assignee' ? api.getMyTasks() : api.getTasks(),
        api.getNotifications()
      ]);

      if (results[0].status === 'fulfilled') setUsers(results[0].value.data);

      const eventsFromApi: Event[] = [];
      if (results[1].status === 'fulfilled') {
        eventsFromApi.push(...results[1].value.data);
      }
      if (results[2].status === 'fulfilled') {
        eventsFromApi.push(...results[2].value.data);
      }

      if (eventsFromApi.length > 0) {
        const uniqueEvents = Array.from(
          eventsFromApi.reduce((acc, event) => {
            if (event?.id) {
              acc.set(event.id, event);
            }
            return acc;
          }, new Map<string, Event>()).values()
        );

        uniqueEvents.sort((a, b) => {
          const keyA = `${normalizeDate(a.date)}T${padTime(a.startTime)}`;
          const keyB = `${normalizeDate(b.date)}T${padTime(b.startTime)}`;
          return keyA.localeCompare(keyB);
        });

        setEvents(uniqueEvents);
      }

      if (results[3].status === 'fulfilled') setTasks(results[3].value.data);
      if (results[4].status === 'fulfilled') setNotifications(results[4].value.data);
      
      // Log failures for debugging
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          const endpoints = ['users', 'events', 'public events', 'tasks', 'notifications'];
          console.warn(`Failed to fetch ${endpoints[index]}:`, result.reason);
        }
      });
    } catch (error) {
      console.error("Critical failure during data refresh:", error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('token');
      if (token) {
        try {
          const user = await api.getCurrentUser();
          if (user) {
            setCurrentUser(user);
          } else {
            localStorage.removeItem('token');
          }
        } catch (error) {
          localStorage.removeItem('token');
        }
      }
      setIsLoading(false);
    };
    initAuth();
  }, []);

  useEffect(() => {
    if (currentUser) {
      refreshData();
    }
  }, [currentUser]);

  const login = async (email: string, password?: string): Promise<boolean> => {
    try {
      if (!password) {
        throw toAppError('Password is required.', 'Password is required.', 'VALIDATION_ERROR', 400);
      }
      setIsLoading(true);
      const response = await api.login(email, password);
      setCurrentUser(response.user);
      localStorage.setItem('token', response.token);
      if (response.refreshToken) {
        localStorage.setItem('refreshToken', response.refreshToken);
      }
      return true;
    } catch (error) {
      const appError = toAppError(error, 'Login failed. Please check your credentials and try again.', 'LOGIN_ERROR', 401);
      console.error('Login failed:', appError);
      throw appError;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    api.logout();
    setCurrentUser(null);
    setEvents([]);
    setTasks([]);
    setNotifications([]);
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
  };

  const register = async (user: Partial<User> & { password?: string }): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.register(user);
      await refreshData();
      return true;
    } catch (error) {
      console.error("Registration failed:", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const forgotPassword = async (email: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.forgotPassword(email);
      return true;
    } catch (error) {
      const appError = toAppError(error, 'Failed to send password reset email. Please try again.', 'FORGOT_PASSWORD_ERROR', 400);
      console.error('Forgot password failed:', appError);
      throw appError;
    } finally {
      setIsLoading(false);
    }
  };

  const suspendUser = async (uid: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.suspendUser(uid);
      await refreshData();
      return true;
    } catch (error) {
      console.error("Suspend user failed:", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const unsuspendUser = async (uid: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.unsuspendUser(uid);
      await refreshData();
      return true;
    } catch (error) {
      console.error("Unsuspend user failed:", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const deleteUser = async (uid: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.deleteUser(uid);
      await refreshData();
      return true;
    } catch (error) {
      console.error("Delete user failed:", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const updateUserRole = async (uid: string, role: string): Promise<boolean> => {
    try {
      setIsLoading(true);
      await api.updateUserRole(uid, role);
      await refreshData();
      return true;
    } catch (error) {
      console.error("Update user role failed:", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const addEvent = async (event: Omit<Event, "id">) => {
    const response = await api.createEvent(event);
    if (response.data) {
      setEvents(prev => [...prev, response.data]);
    }
    await refreshData();
  };

  const updateEvent = async (id: string, eventUpdate: Partial<Event>) => {
    const response = await api.updateEvent(id, eventUpdate);
    if (response.data) {
      setEvents(prev => prev.map(e => e.id === id ? { ...e, ...response.data } : e));
    }
    await refreshData();
  };

  const deleteEvent = async (id: string) => {
    await api.deleteEvent(id);
    setEvents(prev => prev.filter(e => e.id !== id));
    await refreshData();
  };

  const addTask = async (task: Omit<Task, "id">) => {
    await api.createTask(task);
    await refreshData();
  };

  const updateTask = async (id: string, taskUpdate: Partial<Task>) => {
    await api.updateTask(id, taskUpdate);
    await refreshData();
  };

  const deleteTask = async (id: string) => {
    await api.deleteTask(id);
    await refreshData();
  };

  const markNotificationAsRead = async (id: string) => {
    await api.markNotificationAsRead(id);
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  };

  const markAllNotificationsAsRead = async () => {
    await api.markAllNotificationsAsRead();
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };

  return (
    <AppContext.Provider
      value={{
        currentUser,
        users,
        events,
        tasks,
        notifications,
        isLoading,
        login,
        logout,
        register,
        forgotPassword,
        suspendUser,
        unsuspendUser,
        deleteUser,
        updateUserRole,
        addEvent,
        updateEvent,
        deleteEvent,
        addTask,
        updateTask,
        deleteTask,
        markNotificationAsRead,
        markAllNotificationsAsRead,
        refreshData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (context === undefined) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
}
