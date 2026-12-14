import { IApiAdapter } from './apiAdapter';
import { User, Event, Task, Notification, OutputType } from '../../app/types';
import { ApiResponse, PaginatedResponse, QueryParams, AuthResponse, AppError } from '../types';

/**
 * REST API Adapter
 * Implementation for a standard RESTful backend.
 * Uses fetch to communicate with the server and performs field mapping.
 */
export class RestAdapter implements IApiAdapter {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private refreshPromise: Promise<string | null> | null = null;

  /**
   * Exchanges the stored refresh token for a new ID token.
   * Concurrent callers share a single in-flight refresh.
   */
  private refreshIdToken(): Promise<string | null> {
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        const refreshToken = localStorage.getItem('refreshToken');
        if (!refreshToken) return null;
        try {
          const res = await fetch(`${this.baseUrl}/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
          });
          if (!res.ok) throw new Error('Refresh failed');
          const json = await res.json();
          const { token, refreshToken: newRefreshToken } = json.data || {};
          if (!token) throw new Error('Refresh failed');
          localStorage.setItem('token', token);
          if (newRefreshToken) localStorage.setItem('refreshToken', newRefreshToken);
          return token as string;
        } catch {
          localStorage.removeItem('token');
          localStorage.removeItem('refreshToken');
          return null;
        }
      })().finally(() => {
        this.refreshPromise = null;
      });
    }
    return this.refreshPromise;
  }

  private async request<T>(path: string, options?: RequestInit, isRetry = false): Promise<ApiResponse<T>> {
    const token = localStorage.getItem('token');

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
          ...options?.headers,
        },
      });
    } catch (error: any) {
      throw new AppError(
        `Unable to connect to backend server at ${this.baseUrl}. Please make sure the backend is running and reachable.`,
        'NETWORK_ERROR',
        503,
        error
      );
    }

    // ID token likely expired: refresh once and retry
    if (response.status === 401 && !isRetry && token && !path.startsWith('/auth/login')) {
      const newToken = await this.refreshIdToken();
      if (newToken) {
        return this.request<T>(path, options, true);
      }
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new AppError(
        errorData.message || errorData.error || 'API Request failed',
        errorData.code || 'API_ERROR',
        response.status,
        errorData
      );
    }

    const json = await response.json();
    
    // Normalize response: ensure it always has a 'data' property
    if (json && typeof json === 'object' && 'data' in json) {
      return json as ApiResponse<T>;
    } else {
      return { data: json as T, status: response.status };
    }
  }

  private mapUser(user: any): User {
    if (!user) return {} as User;
    return {
      id: user.uid || user.id,
      fullName: user.full_name || user.fullName || user.displayName,
      workEmail: user.email || user.workEmail,
      role: user.role,
      department: user.department || 'General',
      phone: user.phone || '',
      photoUrl: user.photo_url || user.photoUrl,
      suspended: !!(user.suspended),
    };
  }

  private mapEvent(event: any): Event {
    if (!event) return {} as Event;
    
    // Robust date normalization
    let dateStr = event.date || '';
    if (dateStr && typeof dateStr === 'object') {
      if (dateStr._seconds) {
        // Firestore Timestamp object
        dateStr = new Date(dateStr._seconds * 1000).toISOString().split('T')[0];
      } else if (dateStr.toDate) {
        // Firestore Timestamp class
        dateStr = dateStr.toDate().toISOString().split('T')[0];
      }
    } else if (typeof dateStr === 'string') {
      dateStr = dateStr.split('T')[0];
    }

    return {
      id: event.id,
      title: event.title,
      date: dateStr,
      startTime: event.start_time || event.startTime || '00:00',
      endTime: event.end_time || event.endTime || '23:59',
      description: event.description,
      attendeeIds: event.assignees || event.attendeeIds || [],
      createdBy: event.created_by || event.createdBy,
      status: event.status,
      outputTypes: (() => {
        const raw = event.outputTypes || event.output_types || event.outputType || event.output_type;
        const list: string[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
        // Older events stored labels like "TV Package"; keep the first word
        return [...new Set(list.map((t) => String(t).split(' ')[0]))] as OutputType[];
      })(),
      priority: event.priority,
      category: event.category || 'General',
      isPublic: event.is_public || event.isPublic,
      type: event.type
    };
  }

  private mapTask(task: any): Task {
    if (!task) return {} as Task;
    return {
      id: task.id,
      title: task.title,
      dueDate: task.due_date || task.dueDate,
      assigneeIds: task.assignee_ids || task.assigneeIds || [],
      status: task.status,
      priority: task.priority,
      createdBy: task.created_by || task.createdBy,
      description: task.description,
      createdAt: task.created_at || task.createdAt,
    };
  }

  async suspendUser(uid: string): Promise<ApiResponse<User>> {
    const response = await this.request<any>(`/auth/users/${uid}/suspend`, {
      method: 'PATCH',
    });
    return {
      ...response,
      data: this.mapUser(response.data?.data || response.data)
    };
  }

  async unsuspendUser(uid: string): Promise<ApiResponse<User>> {
    const response = await this.request<any>(`/auth/users/${uid}/unsuspend`, {
      method: 'PATCH',
    });
    return {
      ...response,
      data: this.mapUser(response.data?.data || response.data)
    };
  }

  async deleteUser(uid: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/auth/users/${uid}`, { method: 'DELETE' });
  }

  async updateUserRole(uid: string, role: string): Promise<ApiResponse<User>> {
    const response = await this.request<any>(`/auth/users/${uid}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return {
      ...response,
      data: this.mapUser(response.data?.data || response.data)
    };
  }

  async getPublicEvents(): Promise<ApiResponse<Event[]>> {
    const response = await this.request<any>('/events/public');
    const events = Array.isArray(response.data?.data) 
      ? response.data.data.map((e: any) => this.mapEvent(e))
      : Array.isArray(response.data)
      ? response.data.map((e: any) => this.mapEvent(e))
      : [];
    
    return {
      ...response,
      data: events
    };
  }

  // --- Auth ---
  async login(email: string, password: string): Promise<AuthResponse> {
    const response = await this.request<any>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });

    const data = response.data;
    if (!data || !data.token || !data.uid) {
      throw new AppError('Login failed. Invalid response from server.', 'AUTH_ERROR', 502);
    }

    return {
      user: this.mapUser({
        uid: data.uid,
        email: data.email,
        fullName: data.fullName || data.displayName,
        role: data.role || 'assignee',
        department: data.department,
        phone: data.phone,
      }),
      token: data.token,
      refreshToken: data.refreshToken || '',
    };
  }

  async logout(): Promise<void> {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
  }

  async register(user: Partial<User> & { password?: string }): Promise<boolean> {
    const response = await this.request<any>('/auth/create-user', {
      method: 'POST',
      body: JSON.stringify({
        email: user.workEmail,
        password: user.password || 'password123',
        fullName: user.fullName,
        role: user.role,
        department: user.department,
        phone: user.phone,
      }),
    });
    return {
      ...response,
      data: this.mapUser(response.data)
    };
  }

  async getCurrentUser(): Promise<User | null> {
    try {
      const token = localStorage.getItem('token');
      if (!token) return null;
      const response = await this.request<any>('/auth/me');
      return this.mapUser(response.data);
    } catch (error) {
      return null;
    }
  }

  async refreshToken(token: string): Promise<AuthResponse> {
    throw new Error('Not implemented');
  }

  async forgotPassword(email: string): Promise<ApiResponse<void>> {
    return this.request<void>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  // --- Users ---
  async getUsers(params?: QueryParams): Promise<PaginatedResponse<User>> {
    const query = new URLSearchParams(params as any).toString();
    const response = await this.request<any>('/auth/users?' + query);
    
    const data = response.data.data || response.data;
    const users = Array.isArray(data) ? data.map(u => this.mapUser(u)) : [];

    return {
      data: users,
      total: response.data.total || users.length,
      page: response.data.page || 1,
      limit: response.data.limit || users.length,
      totalPages: response.data.totalPages || 1,
      status: response.status
    };
  }

  async getUserById(id: string): Promise<ApiResponse<User>> {
    const response = await this.request<any>(`/users/${id}`);
    return {
      ...response,
      data: this.mapUser(response.data)
    };
  }

  // --- Events ---
  async getEvents(params?: QueryParams): Promise<PaginatedResponse<Event>> {
    const query = new URLSearchParams(params as any).toString();
    const response = await this.request<any>('/events?' + query);
    
    const data = response.data.data || response.data;
    const events = Array.isArray(data) ? data.map(e => this.mapEvent(e)) : [];

    return {
      data: events,
      total: response.data.total || events.length,
      page: response.data.page || 1,
      limit: response.data.limit || events.length,
      totalPages: response.data.totalPages || 1,
      status: response.status
    };
  }

  async getEventById(id: string): Promise<ApiResponse<Event>> {
    const response = await this.request<any>(`/events/${id}`);
    return {
      ...response,
      data: this.mapEvent(response.data)
    };
  }

  async createEvent(event: Partial<Event>): Promise<ApiResponse<Event>> {
    const backendEvent = {
      title: event.title,
      date: event.date,
      description: event.description,
      category: event.category,
      outputTypes: event.outputTypes,
      assignees: event.attendeeIds,
      start_time: event.startTime,
      end_time: event.endTime,
    };

    const response = await this.request<any>('/events', {
      method: 'POST',
      body: JSON.stringify(backendEvent),
    });
    return {
      ...response,
      data: this.mapEvent(response.data)
    };
  }

  async updateEvent(id: string, event: Partial<Event>): Promise<ApiResponse<Event>> {
    const response = await this.request<any>(`/events/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(event),
    });
    return {
      ...response,
      data: this.mapEvent(response.data)
    };
  }

  async deleteEvent(id: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/events/${id}`, { method: 'DELETE' });
  }

  // --- Tasks ---
  async getTasks(params?: QueryParams): Promise<PaginatedResponse<Task>> {
    const query = new URLSearchParams(params as any).toString();
    const response = await this.request<any>('/tasks?' + query);
    
    const data = response.data.data || response.data;
    const tasks = Array.isArray(data) ? data.map(t => this.mapTask(t)) : [];

    return {
      data: tasks,
      total: response.data.total || tasks.length,
      page: response.data.page || 1,
      limit: response.data.limit || tasks.length,
      totalPages: response.data.totalPages || 1,
      status: response.status
    };
  }

  async getMyTasks(params?: QueryParams): Promise<PaginatedResponse<Task>> {
    const query = new URLSearchParams(params as any).toString();
    const response = await this.request<any>('/tasks/my-tasks?' + query);
    
    const data = response.data.data || response.data;
    const tasks = Array.isArray(data) ? data.map(t => this.mapTask(t)) : [];

    return {
      data: tasks,
      total: response.data.total || tasks.length,
      page: response.data.page || 1,
      limit: response.data.limit || tasks.length,
      totalPages: response.data.totalPages || 1,
      status: response.status
    };
  }

  async getTaskById(id: string): Promise<ApiResponse<Task>> {
    const response = await this.request<any>(`/tasks/${id}`);
    return {
      ...response,
      data: this.mapTask(response.data)
    };
  }

  async createTask(task: Partial<Task>): Promise<ApiResponse<Task>> {
    const response = await this.request<any>('/tasks', {
      method: 'POST',
      body: JSON.stringify({
        ...task,
        assigneeIds: task.assigneeIds || [],
      }),
    });
    return {
      ...response,
      data: this.mapTask(response.data?.data || response.data)
    };
  }

  async updateTask(id: string, task: Partial<Task>): Promise<ApiResponse<Task>> {
    const response = await this.request<any>(`/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...task,
        assigneeIds: task.assigneeIds || undefined,
      }),
    });
    return {
      ...response,
      data: this.mapTask(response.data?.data || response.data)
    };
  }

  async deleteTask(id: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/tasks/${id}`, { method: 'DELETE' });
  }

  // --- Notifications ---
  async getNotifications(params?: QueryParams): Promise<PaginatedResponse<Notification>> {
    const query = new URLSearchParams(params as any).toString();
    const response = await this.request<any>('/notifications?' + query);
    
    const data = response.data.data || response.data;
    const notifications = Array.isArray(data) ? data : [];

    return {
      data: notifications,
      total: response.data.total || notifications.length,
      page: response.data.page || 1,
      limit: response.data.limit || notifications.length,
      totalPages: response.data.totalPages || 1,
      status: response.status
    };
  }

  async markNotificationAsRead(id: string): Promise<ApiResponse<Notification>> {
    return this.request<Notification>(`/notifications/${id}/read`, { method: 'PATCH' });
  }

  async markAllNotificationsAsRead(): Promise<ApiResponse<void>> {
    return this.request<void>('/notifications/read-all', { method: 'PATCH' });
  }

  async deleteNotification(id: string): Promise<ApiResponse<void>> {
    return this.request<void>(`/notifications/${id}`, { method: 'DELETE' });
  }
}
