import { useEffect } from "react";
import { Outlet, useLocation, useMatch } from "react-router-dom";
import { ROUTES } from "@/router/paths";
import { Header } from "./Header";
import { Sidebar } from "./Sidebar";
import { ErrorBoundary } from "@/shared/components/feedback/ErrorBoundary";
import { Toaster } from "@/components/ui/sonner";
import { initAuth } from "@/features/auth/services/auth.service";
import { useUserStore } from "@/shared/stores/user.store";

export function MainLayout() {
    const { pathname } = useLocation();
    const inAuthoring = Boolean(useMatch(`${ROUTES.AI_AUTHORING}/*`));
    const user = useUserStore((s) => s.user);

    useEffect(() => {
        initAuth();
    }, []);

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);

    return (
        <div className="min-h-screen flex flex-col">
            <Header />
            <div className="flex flex-1 overflow-hidden">
                {user && <Sidebar key={inAuthoring ? "authoring" : "library"} initiallyCollapsed={inAuthoring} />}
                <main className="flex-1 overflow-auto">
                    <ErrorBoundary>
                        <Outlet />
                    </ErrorBoundary>
                </main>
            </div>
            <Toaster position="bottom-right" />
        </div>
    );
}
