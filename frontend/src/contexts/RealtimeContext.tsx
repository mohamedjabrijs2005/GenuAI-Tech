'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { getApiBaseUrl } from '@/lib/env';
import { useAuth } from './AuthContext';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface RealtimeEvent {
  id?: number;
  type: string;
  timestamp?: string;
  [key: string]: unknown;
}

type EventHandler = (event: RealtimeEvent) => void;

interface RealtimeContextValue {
  status: RealtimeStatus;
  lastEventAt: string | null;
  subscribe: (eventName: string, handler: EventHandler) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  status: 'offline',
  lastEventAt: null,
  subscribe: () => () => {},
});

function parseSseBlock(block: string): { event: string; data: string } | null {
  const lines = block.split(/\r?\n/);
  let event = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    const colonIdx = line.indexOf(':');
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    const rawValue = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
    const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

    if (field === 'event') event = value.trim() || 'message';
    else if (field === 'data') dataLines.push(value);
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join('\n') };
}

export function RealtimeProvider({ children }: { children: React.ReactNode }) {
  const { user, refreshAuth } = useAuth();
  const [status, setStatus] = useState<RealtimeStatus>('offline');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const listenersRef = useRef<Map<string, Set<EventHandler>>>(new Map());
  const refreshAuthRef = useRef(refreshAuth);

  useEffect(() => {
    refreshAuthRef.current = refreshAuth;
  }, [refreshAuth]);

  const dispatchEvent = useCallback((event: RealtimeEvent) => {
    setLastEventAt(event.timestamp || new Date().toISOString());

    const exact = listenersRef.current.get(event.type);
    if (exact) {
      for (const fn of Array.from(exact)) {
        try { fn(event); } catch (_) {}
      }
    }
    const wildcard = listenersRef.current.get('*');
    if (wildcard) {
      for (const fn of Array.from(wildcard)) {
        try { fn(event); } catch (_) {}
      }
    }
  }, []);

  const subscribe = useCallback((eventName: string, handler: EventHandler) => {
    let set = listenersRef.current.get(eventName);
    if (!set) {
      set = new Set();
      listenersRef.current.set(eventName, set);
    }
    set.add(handler);
    return () => {
      const current = listenersRef.current.get(eventName);
      if (current) {
        current.delete(handler);
        if (current.size === 0) listenersRef.current.delete(eventName);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.id) {
      setStatus('offline');
      return;
    }

    const token = localStorage.getItem('genuai_token');
    if (!token) {
      setStatus('offline');
      return;
    }

    let cancelled = false;
    let activeController: AbortController | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (cancelled) return;
      const latestToken = localStorage.getItem('genuai_token');
      if (!latestToken) {
        setStatus('offline');
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      const controller = new AbortController();
      activeController = controller;

      try {
        const response = await fetch(`${getApiBaseUrl()}/events/stream`, {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            Authorization: `Bearer ${latestToken}`,
            'Cache-Control': 'no-cache',
          },
          signal: controller.signal,
          cache: 'no-store',
        });

        if (response.status === 401 || response.status === 403) {
          setStatus('offline');
          return;
        }
        if (!response.ok || !response.body) {
          throw new Error(`SSE HTTP ${response.status}`);
        }

        attempt = 0;
        setStatus('connected');

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() || '';

          for (const block of blocks) {
            const parsed = parseSseBlock(block);
            if (!parsed) continue;
            try {
              const payload = JSON.parse(parsed.data) as RealtimeEvent;
              const evt: RealtimeEvent = {
                ...payload,
                type: payload.type || parsed.event,
              };
              dispatchEvent(evt);

              if (evt.type === 'company:status_updated') {
                refreshAuthRef.current().catch(() => {});
              }
              if (evt.type === 'notification') {
                const notif = evt.notification as { title?: string } | undefined;
                if (notif?.title) {
                  toast(notif.title, { icon: '🔔', duration: 4000 });
                }
              }
            } catch (_) {}
          }
        }
      } catch (_) {
        if (cancelled) return;
      }

      if (!cancelled) {
        attempt += 1;
        setStatus('reconnecting');
        const delay = Math.min(1000 * 2 ** Math.min(attempt, 4), 15000);
        const jitter = Math.floor(Math.random() * 400);
        retryTimer = setTimeout(connect, delay + jitter);
      }
    };

    connect();

    const onOnline = () => {
      if (!cancelled) {
        if (retryTimer) clearTimeout(retryTimer);
        if (activeController) activeController.abort();
        attempt = 0;
        connect();
      }
    };
    window.addEventListener('online', onOnline);

    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      if (retryTimer) clearTimeout(retryTimer);
      if (activeController) activeController.abort();
      setStatus('offline');
    };
  }, [user?.id, dispatchEvent]);

  return (
    <RealtimeContext.Provider value={{ status, lastEventAt, subscribe }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}

export function useRealtimeEvent(eventName: string, handler: EventHandler) {
  const { subscribe } = useRealtime();
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    return subscribe(eventName, (event) => handlerRef.current(event));
  }, [eventName, subscribe]);
}
