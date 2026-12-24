import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, STORAGE_KEYS } from '../api/client';
import type { LoginRequest, ProjectRead, RegisterRequest, UserRead } from '../types/api';

interface WorkspaceContextValue {
  user: UserRead | null;
  projects: ProjectRead[];
  jwtToken: string | null;
  apiKey: string;
  projectId: string;
  environmentId: string;
  loadingUser: boolean;
  backendHealthy: boolean | null;
  dbReady: boolean | null;
  login: (payload: LoginRequest) => Promise<UserRead>;
  register: (payload: RegisterRequest) => Promise<UserRead>;
  logout: () => void;
  setApiKey: (key: string) => void;
  setProjectId: (id: string) => void;
  setEnvironmentId: (id: string) => void;
  syncDiscoveredIds: (ids: { projectId?: string | null; environmentId?: string | null }) => void;
  refreshHealth: () => Promise<void>;
  refreshProjects: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [jwtToken, setJwtToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.JWT),
  );
  const [user, setUser] = useState<UserRead | null>(null);
  const [projects, setProjects] = useState<ProjectRead[]>([]);
  const [loadingUser, setLoadingUser] = useState<boolean>(!!localStorage.getItem(STORAGE_KEYS.JWT));

  const [apiKey, setApiKeyState] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.API_KEY) || '',
  );
  const [projectId, setProjectIdState] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.PROJECT_ID) || '',
  );
  const [environmentId, setEnvironmentIdState] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.ENV_ID) || '',
  );

  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);
  const [dbReady, setDbReady] = useState<boolean | null>(null);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await api.getHealth();
      setBackendHealthy(h.status === 'ok');
    } catch {
      setBackendHealthy(false);
    }

    try {
      const r = await api.getReadiness();
      setDbReady(r.status === 'ready' && r.db === 'ok');
    } catch {
      setDbReady(false);
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    if (!localStorage.getItem(STORAGE_KEYS.JWT)) {
      setProjects([]);
      return;
    }
    try {
      const list = await api.listProjects();
      setProjects(list);
      if (list.length > 0) {
        const storedProjectId = localStorage.getItem(STORAGE_KEYS.PROJECT_ID) || '';
        const matchedProject = list.find((p) => p.id === storedProjectId) ?? list[0];
        if (matchedProject.id !== storedProjectId) {
          localStorage.setItem(STORAGE_KEYS.PROJECT_ID, matchedProject.id);
          setProjectIdState(matchedProject.id);
        }

        const storedEnvId = localStorage.getItem(STORAGE_KEYS.ENV_ID) || '';
        const matchedEnv =
          matchedProject.environments.find((e) => e.id === storedEnvId) ??
          matchedProject.environments.find((e) => e.is_default) ??
          matchedProject.environments[0];
        if (matchedEnv && matchedEnv.id !== storedEnvId) {
          localStorage.setItem(STORAGE_KEYS.ENV_ID, matchedEnv.id);
          setEnvironmentIdState(matchedEnv.id);
        }
      }
    } catch {
      // Keep existing state if projects fetch fails transiently
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    let active = true;
    if (!jwtToken) {
      setUser(null);
      setProjects([]);
      setLoadingUser(false);
      return;
    }

    setLoadingUser(true);
    api
      .getMe()
      .then((me) => {
        if (active) {
          setUser(me);
          void refreshProjects();
        }
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(STORAGE_KEYS.JWT);
          setJwtToken(null);
          setUser(null);
          setProjects([]);
        }
      })
      .finally(() => {
        if (active) setLoadingUser(false);
      });

    return () => {
      active = false;
    };
  }, [jwtToken, refreshProjects]);

  const login = useCallback(
    async (payload: LoginRequest) => {
      const tokenRes = await api.login(payload);
      localStorage.setItem(STORAGE_KEYS.JWT, tokenRes.access_token);
      setJwtToken(tokenRes.access_token);
      const me = await api.getMe();
      setUser(me);
      await refreshProjects();
      return me;
    },
    [refreshProjects],
  );

  const register = useCallback(async (payload: RegisterRequest) => {
    return api.register(payload);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(STORAGE_KEYS.JWT);
    setJwtToken(null);
    setUser(null);
    setProjects([]);
  }, []);

  const setApiKey = useCallback((key: string) => {
    const trimmed = key.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEYS.API_KEY, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEYS.API_KEY);
    }
    setApiKeyState(trimmed);
  }, []);

  const setProjectId = useCallback((id: string) => {
    const trimmed = id.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEYS.PROJECT_ID, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEYS.PROJECT_ID);
    }
    setProjectIdState(trimmed);
  }, []);

  const setEnvironmentId = useCallback((id: string) => {
    const trimmed = id.trim();
    if (trimmed) {
      localStorage.setItem(STORAGE_KEYS.ENV_ID, trimmed);
    } else {
      localStorage.removeItem(STORAGE_KEYS.ENV_ID);
    }
    setEnvironmentIdState(trimmed);
  }, []);

  const syncDiscoveredIds = useCallback(
    (ids: { projectId?: string | null; environmentId?: string | null }) => {
      if (ids.projectId && !localStorage.getItem(STORAGE_KEYS.PROJECT_ID)) {
        localStorage.setItem(STORAGE_KEYS.PROJECT_ID, ids.projectId);
        setProjectIdState(ids.projectId);
      }
      if (ids.environmentId && !localStorage.getItem(STORAGE_KEYS.ENV_ID)) {
        localStorage.setItem(STORAGE_KEYS.ENV_ID, ids.environmentId);
        setEnvironmentIdState(ids.environmentId);
      }
    },
    [],
  );

  return (
    <WorkspaceContext.Provider
      value={{
        user,
        projects,
        jwtToken,
        apiKey,
        projectId,
        environmentId,
        loadingUser,
        backendHealthy,
        dbReady,
        login,
        register,
        logout,
        setApiKey,
        setProjectId,
        setEnvironmentId,
        syncDiscoveredIds,
        refreshHealth,
        refreshProjects,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
