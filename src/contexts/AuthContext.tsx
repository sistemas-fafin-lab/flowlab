import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { UserProfile } from "../types";
import { comPapeisDaPessoa } from "../modules/eva/domain/papeis";
import { podeEntrar } from "./acessoLogin";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  userProfile: UserProfile | null;
  loading: boolean;
  isInitialized: boolean;
  pendingAuthError: string | null;
  signIn: (email: string, password: string) => Promise<{ data: any; error: any }>;
  signOut: () => Promise<{ error: any }>;
  resetPassword: (email: string) => Promise<{ data: any; error: any }>;
  refreshProfile: () => void;
  authenticated: boolean;
  clearPendingAuthError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [isInitialized, setIsInitialized] = useState(false);
  const [pendingAuthError, setPendingAuthError] = useState<string | null>(null);

  const userProfileRef = useRef<UserProfile | null>(null);
  useEffect(() => {
    userProfileRef.current = userProfile;
  }, [userProfile]);

  const loadUserProfile = useCallback(async (userId: string) => {
    try {
      const [{ data, error }, papeisEva] = await Promise.all([
        supabase
          .from("user_profiles")
          // Colunas explícitas: cpf, birth_date e deleted_snapshot não são legíveis por
          // authenticated (20261202190000_user_profiles_sem_cpf_para_todos), e select('*') falharia.
          .select("id, email, name, department, created_at, updated_at, custom_role_id, deleted_at, disabled_at, custom_roles(id, name, permissions, board_id)")
          .eq("id", userId)
          .single(),
        // EVA (D33): as três permissões dela podem vir da aba Permissões, no lugar do cargo.
        supabase
          .from("ti_agente_papeis")
          .select("configura, gestor, aprova")
          .eq("user_id", userId)
          .maybeSingle(),
      ]);

      if (error && error.code !== "PGRST116") {
        console.error("Erro ao carregar perfil:", error);
        setLoading(false);
        return;
      }

      // Sessão restaurada (ou link de recuperação) não passa por signIn: a mesma regra vale aqui.
      if (data && !podeEntrar(data)) {
        setPendingAuthError("Acesso não autorizado. Contate o administrador.");
        setUserProfile(null);
        await supabase.auth.signOut({ scope: "local" });
        return;
      }

      if (data) {
        // As permissões vêm só do cargo (custom_roles). A coluna legada role não conta
        // (20261015180000_perm_sem_role_legado): sem cargo, nenhuma permissão.
        const customRole = data.custom_roles as any;
        const permissions: string[] = comPapeisDaPessoa(
          customRole?.permissions ?? [],
          papeisEva.error ? null : papeisEva.data,
        );

        setUserProfile({
          id: data.id,
          email: data.email,
          name: data.name,
          department: data.department,
          createdAt: data.created_at,
          updatedAt: data.updated_at,
          customRoleId: data.custom_role_id,
          permissions,
          roleName: customRole?.name,
          boardId: customRole?.board_id ?? null,
        });
      } else {
        setUserProfile(null);
      }
    } catch (error) {
      console.error("Erro ao carregar perfil:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        loadUserProfile(session.user.id);
      } else {
        setLoading(false);
        setIsInitialized(true);
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") {
        return;
      }

      setSession(session);
      setUser(session?.user ?? null);

      if (session?.user) {
        const shouldReloadProfile =
          (event === "SIGNED_IN" || event === "INITIAL_SESSION") &&
          !userProfileRef.current;

        if (shouldReloadProfile) {
          setLoading(true);
          loadUserProfile(session.user.id);
        }
      } else {
        if (event === "SIGNED_OUT") {
          setUserProfile(null);
          setLoading(false);
          setIsInitialized(false);
        }
      }

      if (event === "INITIAL_SESSION") {
        setIsInitialized(true);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadUserProfile]);

  const resetPassword = async (email: string) => {
    return await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
  };

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      return { data, error };
    }

    // Quem pode entrar: conta com perfil, nem desativada nem excluída (acessoLogin.ts).
    const { data: perfil, error: profileError } = await supabase
      .from("user_profiles")
      .select("disabled_at, deleted_at")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileError || !podeEntrar(perfil)) {
      setPendingAuthError("Acesso não autorizado. Contate o administrador.");
      await supabase.auth.signOut({ scope: "local" });
      return {
        data: null as any,
        error: new Error("Acesso não autorizado. Contate o administrador.") as any,
      };
    }

    return { data, error };
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    setUserProfile(null);
    setPendingAuthError(null);
    return { error };
  };

  const clearPendingAuthError = useCallback(() => {
    setPendingAuthError(null);
  }, []);

  const refreshProfile = useCallback(() => {
    if (user) loadUserProfile(user.id);
  }, [user, loadUserProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        userProfile,
        loading,
        isInitialized,
        pendingAuthError,
        signIn,
        signOut,
        resetPassword,
        refreshProfile,
        authenticated: !!session,
        clearPendingAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth deve ser usado dentro de um AuthProvider");
  }
  return context;
};
