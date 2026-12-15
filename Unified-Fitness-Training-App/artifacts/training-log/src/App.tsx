import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import { ThemeProvider } from 'next-themes';
import { Layout } from '@/components/layout';

import WorkoutPage from '@/pages/workout';
import { WorkoutProvider } from '@/workout/store';
import NotFound from '@/pages/not-found';
import Dashboard from '@/pages/dashboard';
import RunsList from '@/pages/runs';
import LogRunForm from '@/pages/runs-new';
import LiftsList from '@/pages/lifts';
import LogLiftForm from '@/pages/lifts-new';
import LiftDetail from '@/pages/lifts-detail';
import Progress from '@/pages/progress';
import CalendarPage from '@/pages/calendar';
import Plans from '@/pages/plans';
import Templates from '@/pages/templates';
import TemplateForm from '@/pages/templates-new';
import PRs from '@/pages/prs';
import Profile from '@/pages/profile';
import SettingsPage from '@/pages/settings';
import NewActivity from '@/pages/activities-new';

const queryClient = new QueryClient();

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/workout" component={WorkoutPage} />
        
        <Route path="/runs" component={RunsList} />
        <Route path="/runs/new" component={LogRunForm} />
        <Route path="/activities/new" component={NewActivity} />
        <Route path="/profile" component={Profile} />
        <Route path="/settings/:section?" component={SettingsPage} />
        
        <Route path="/lifts" component={LiftsList} />
        <Route path="/lifts/new" component={LogLiftForm} />
        <Route path="/lifts/:id" component={LiftDetail} />
        
        <Route path="/progress" component={Progress} />

        <Route path="/calendar" component={CalendarPage} />

        <Route path="/plans" component={Plans} />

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
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
            <WorkoutProvider>
              <Router />
            </WorkoutProvider>
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
