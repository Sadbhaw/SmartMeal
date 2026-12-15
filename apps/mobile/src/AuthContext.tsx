import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { authClient } from "./authClient";

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  userEmail: string | null;
  register: (email: string, password: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const attempt = useRef(0);

  useEffect(() => {
    checkAuth();
    const unsubscribe = authClient.subscribeSessionExpired(() => {
      attempt.current++;
      setIsLoading(false);
      setUserEmail(null);
      setIsAuthenticated(false);
    });
    return () => { attempt.current++; unsubscribe(); };
  }, []);

  const checkAuth = async () => {
    const id = ++attempt.current;
    try {
      const tokens = await authClient.getStoredTokens();
      if (id !== attempt.current) return;
      if (tokens) {
        const user = await authClient.getCurrentUser();
        if (id !== attempt.current) return;
        setUserEmail(user.email);
        setIsAuthenticated(true);
      } else {
        setIsAuthenticated(false);
      }
    } catch {
      if (id !== attempt.current) return;
      setUserEmail(null);
      setIsAuthenticated(false);
      await authClient.clearTokens();
    } finally {
      if (id === attempt.current) setIsLoading(false);
    }
  };

  const authenticate = async (method: "login" | "register", email: string, password: string) => {
    const id = ++attempt.current;
    const tokens = await authClient[method](email, password);
    if (id !== attempt.current) return;
    try {
      await authClient.storeTokens(tokens);
      if (id !== attempt.current) return;
      const user = await authClient.getCurrentUser();
      if (id !== attempt.current) return;
      setUserEmail(user.email);
      setIsAuthenticated(true);
    } catch (error) {
      if (id === attempt.current) await authClient.clearTokens();
      throw error;
    }
  };
  const register = (email: string, password: string) => authenticate("register", email, password);
  const login = (email: string, password: string) => authenticate("login", email, password);

  const logout = async () => {
    const id = ++attempt.current;
    setIsLoading(true);
    setUserEmail(null);
    setIsAuthenticated(false);
    try {
      await authClient.logout();
    } finally {
      if (id === attempt.current) setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ isAuthenticated, isLoading, userEmail, register, login, logout, checkAuth }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};
