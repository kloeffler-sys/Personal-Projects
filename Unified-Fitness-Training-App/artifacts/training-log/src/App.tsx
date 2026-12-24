import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Redirect, Route, Switch, Router as WouterRouter } from 'wouter';
import { ThemeProvider } from 'next-themes';
import { Layout } from '@/components/layout';
import { DeviceSyncProvider } from '@/components/device-sync-provider';

import WorkoutPage from '@/pages/workout';
import { AuthGate } from '@/components/auth-gate';
import NotFound from '@/pages/not-found';
import Dashboard from '@/pages/dashboard';
import WorkoutDetail from '@/pages/workout-detail';
import { useWorkoutLocation } from '@/workout/navigation';
import Progress from '@/pages/progress';
import CalendarPage from '@/pages/calendar';
import Templates from '@/pages/templates';
import TemplateForm from '@/pages/templates-new';
import PRs from '@/pages/prs';
import Join from '@/pages/join';
import Profile from '@/pages/profile';
import SettingsPage from '@/pages/settings';
import EditActivity from '@/pages/activities-edit';
import NewActivity from '@/pages/activities-new';

const queryClient = new QueryClient();

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/workout" component={WorkoutPage} />
        
        {/* Bookmarks from before the unified training log. */}
        <Route path="/runs">
          <Redirect replace to={window.location.hash === "#activities" ? "/workout?tab=history" : "/workout?tab=history&sport=run"} />
        </Route>
        <Route path="/runs/new"><Redirect replace to="/activities/new?type=run" /></Route>
        <Route path="/activities/new" component={NewActivity} />
        <Route path="/activities/:kind/:id/edit" component={EditActivity} />
        <Route path="/join" component={Join} />
        <Route path="/profile" component={Profile} />
        <Route path="/settings/:section?" component={SettingsPage} />
        
        <Route path="/lifts"><Redirect replace to="/workout?tab=history&sport=strength" /></Route>
        <Route path="/lifts/new"><Redirect replace to="/activities/new?type=strength" /></Route>
        <Route path="/lifts/:id"><WorkoutDetail kind="lift" /></Route>
        <Route path="/workouts/run/:id"><WorkoutDetail kind="run" /></Route>
        <Route path="/workouts/activity/:id"><WorkoutDetail kind="activity" /></Route>
        
        <Route path="/progress" component={Progress} />

        <Route path="/calendar" component={CalendarPage} />

        <Route path="/plans"><Redirect replace to="/progress?tab=plans" /></Route>

        <Route path="/templates" component={Templates} />
        <Route path="/templates/new" component={TemplateForm} />
        <Route path="/templates/:id" component={TemplateForm} />

        <Route path="/prs" component={PRs} />
        
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" storageKey="uft.theme" defaultTheme="dark" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter hook={useWorkoutLocation} base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <AuthGate>
              <DeviceSyncProvider>
                <Router />
              </DeviceSyncProvider>
            </AuthGate>
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
