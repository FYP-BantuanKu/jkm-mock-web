import { useCallback, useEffect, useState } from "react";
import Header from "./components/layout/Header";
import ApplicationsPage from "./pages/ApplicationsPage.tsx";
import LoginPage from "./pages/LoginPage";
import ApiDocumentationPage from "./pages/ApiDocPage.tsx";
import { checkSession, logout } from "./services/authService";

function App() {
  const isDocumentationPage = window.location.pathname === "/docs";

  const [adminUsername, setAdminUsername] = useState<string | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const clearAdminState = useCallback(() => {
    setAdminUsername(null);
  }, []);

  // Check administrator session when the application starts
  useEffect(() => {
    // Skip authentication checks for public documentation
    if (isDocumentationPage) {
      return;
    }

    let cancelled = false;

    const verifySession = async () => {
      try {
        const username = await checkSession();

        if (!cancelled) {
          setAdminUsername(username);
        }
      } catch (error) {
        if (!cancelled) {
          setSessionError(
              error instanceof Error
                  ? error.message
                  : "Unable to verify session."
          );
        }
      } finally {
        if (!cancelled) {
          setIsCheckingSession(false);
        }
      }
    };

    void verifySession();

    return () => {
      cancelled = true;
    };
  }, [isDocumentationPage]);

  // Handle successful administrator login
  const handleLoginSuccess = async () => {
    const username = await checkSession();

    if (!username) {
      throw new Error(
          "Login succeeded, but the session could not be verified."
      );
    }

    setAdminUsername(username);
    setSessionError("");
    setLogoutError("");
  };

  // Handle administrator logout
  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }

    setIsLoggingOut(true);
    setLogoutError("");

    try {
      await logout();

      clearAdminState();
    } catch (error) {
      setLogoutError(
          error instanceof Error
              ? error.message
              : "Failed to log out"
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  // Allow access without administrator authentication
  if (isDocumentationPage) {
    return <ApiDocumentationPage />;
  }

  // Display loading state while checking session
  if (isCheckingSession) {
    return (
        <div className="app-loading">
          <p>Checking administrator session...</p>
        </div>
    );
  }

  // Display session verification error
  if (sessionError) {
    return (
        <div className="app-loading">
          <p>{sessionError}</p>

          <button
              type="button"
              onClick={() => window.location.reload()}
          >
            Retry
          </button>
        </div>
    );
  }

  // Display login page when administrator is not authenticated
  if (!adminUsername) {
    return (
        <LoginPage
            onLoginSuccess={handleLoginSuccess}
        />
    );
  }

  return (
      <div className="app-layout">
        <Header
            adminUsername={adminUsername}
            onLogout={handleLogout}
            isLoggingOut={isLoggingOut}
        />

        <main className="app-layout__content">
          {logoutError && (
              <div className="app-message" role="alert">
                <p>{logoutError}</p>
              </div>
          )}

          <ApplicationsPage
              key={adminUsername}
              onSessionExpired={clearAdminState}
          />
        </main>
      </div>
  );
}

export default App;
