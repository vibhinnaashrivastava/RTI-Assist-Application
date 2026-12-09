import React, { createContext, useContext, useState, useEffect } from 'react';
import { services } from '../lib/service';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    let unsubscribe = null;

    const loadUser = async () => {
      try {
        const current = await services.auth.getCurrentUser();
        if (mounted) setUser(current);
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadUser();

    try {
      if (typeof services.auth.onAuthChange === 'function') {
        unsubscribe = services.auth.onAuthChange((nextUser) => {
          if (mounted) setUser(nextUser);
        });
      }
    } catch {
      /* adapter may not support live auth changes */
    }

    const handleAuthExpired = () => setUser(null);
    window.addEventListener('auth-expired', handleAuthExpired);

    return () => {
      mounted = false;
      if (typeof unsubscribe === 'function') unsubscribe();
      window.removeEventListener('auth-expired', handleAuthExpired);
    };
  }, []);

  const login = async (email, password) => {
    const result = await services.auth.login(email, password);
    setUser(result || (await services.auth.getCurrentUser()));
  };

  const register = async (email, password) => {
    const result = await services.auth.register(email, password);
    setUser(result || (await services.auth.getCurrentUser()));
  };

  const logout = async () => {
    try {
      await services.auth.logout();
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
