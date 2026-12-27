import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { AdminRoute, ProtectedRoute } from "./components/RouteGuards";
import { LoadingState } from "./components/UiPrimitives";
import { AuthProvider } from "./context/AuthContext";
import { LoginPage, RegisterPage } from "./pages/AuthPages";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RoleDetailPage, RoleExplorerPage } from "./pages/RolePages";

// Route-level code splitting keeps the initial JS bundle small (splits Recharts & secondary views)
const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
);
const OnboardingPage = lazy(() =>
  import("./pages/OnboardingPage").then((m) => ({ default: m.OnboardingPage })),
);
const ProfilePage = lazy(() =>
  import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
const ResumeUploadPage = lazy(() =>
  import("./pages/ResumeUploadPage").then((m) => ({ default: m.ResumeUploadPage })),
);
const SkillReviewPage = lazy(() =>
  import("./pages/SkillReviewPage").then((m) => ({ default: m.SkillReviewPage })),
);
const MySkillsPage = lazy(() =>
  import("./pages/MySkillsPage").then((m) => ({ default: m.MySkillsPage })),
);
const AnalysesPage = lazy(() =>
  import("./pages/GapAnalysisPages").then((m) => ({ default: m.AnalysesPage })),
);
const AnalysisDetailPage = lazy(() =>
  import("./pages/GapAnalysisPages").then((m) => ({ default: m.AnalysisDetailPage })),
);
const CareerRecommendationsPage = lazy(() =>
  import("./pages/CareerRecommendationsPage").then((m) => ({
    default: m.CareerRecommendationsPage,
  })),
);
const RoadmapPage = lazy(() =>
  import("./pages/RoadmapPage").then((m) => ({ default: m.RoadmapPage })),
);
const ResourcesPage = lazy(() =>
  import("./pages/ResourcesAndProjectsPages").then((m) => ({ default: m.ResourcesPage })),
);
const ProjectsPage = lazy(() =>
  import("./pages/ResourcesAndProjectsPages").then((m) => ({ default: m.ProjectsPage })),
);
const ProgressPage = lazy(() =>
  import("./pages/ProgressPage").then((m) => ({ default: m.ProgressPage })),
);
const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((m) => ({ default: m.AdminPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppShell>
          <Suspense fallback={<LoadingState label="Loading page…" />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/roles" element={<RoleExplorerPage />} />
              <Route path="/roles/:id" element={<RoleDetailPage />} />

              <Route
                path="/onboarding"
                element={
                  <ProtectedRoute>
                    <OnboardingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/resume/upload"
                element={
                  <ProtectedRoute>
                    <ResumeUploadPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/resume/:id/review"
                element={
                  <ProtectedRoute>
                    <SkillReviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/skills"
                element={
                  <ProtectedRoute>
                    <MySkillsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analyses"
                element={
                  <ProtectedRoute>
                    <AnalysesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analyses/:id"
                element={
                  <ProtectedRoute>
                    <AnalysisDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analyses/:id/resources"
                element={
                  <ProtectedRoute>
                    <ResourcesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/analyses/:id/projects"
                element={
                  <ProtectedRoute>
                    <ProjectsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/recommendations"
                element={
                  <ProtectedRoute>
                    <CareerRecommendationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/roadmap"
                element={
                  <ProtectedRoute>
                    <RoadmapPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/resources"
                element={
                  <ProtectedRoute>
                    <ResourcesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/projects"
                element={
                  <ProtectedRoute>
                    <ProjectsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/progress"
                element={
                  <ProtectedRoute>
                    <ProgressPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminPage />
                  </AdminRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </AppShell>
      </AuthProvider>
    </BrowserRouter>
  );
}
