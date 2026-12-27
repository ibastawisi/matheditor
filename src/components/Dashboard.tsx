"use client"
import { useCloudStorageUsage, useLocalStorageUsage, useSession } from '@/queries';
import UserCard from "./User/UserCard";
import Grid from '@mui/material/Grid';
import { Box, CircularProgress, Paper, Typography } from "@mui/material";
import { PieChart } from '@mui/x-charts/PieChart';
import { Cloud, Login, Storage } from '@mui/icons-material';

const Dashboard: React.FC = () => {
  const { user } = useSession();

  return (
    <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, py: 2 }}>
      <UserCard user={user} showActions />
      <StorageChart />
    </Box>
  );
}

export default Dashboard;

const StorageChart: React.FC = () => {
  const { user, isReady: sessionReady } = useSession();
  const localQuery = useLocalStorageUsage();
  const cloudQuery = useCloudStorageUsage(Boolean(user));

  const localUsage = localQuery.data?.usage ?? 0;
  const localDetails = localQuery.data?.details ?? [];
  const cloudUsage = cloudQuery.data?.usage ?? 0;
  const cloudDetails = cloudQuery.data?.details ?? [];
  const isCloudLoading = !sessionReady || (Boolean(user) && cloudQuery.isPending && !cloudQuery.isPaused);

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 6 }}>
        <Paper sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', p: 2 }}>
          <Typography variant='overline' gutterBottom sx={{ alignSelf: 'start', userSelect: 'none' }}>Local Storage</Typography>
          {localQuery.isPending && (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: 300, gap: 2 }}>
              <CircularProgress disableShrink />
            </Box>
          )}
          {!localQuery.isPending && !localUsage && (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: 300, gap: 2 }}>
              <Storage sx={{ width: 64, height: 64, fontSize: 64 }} />
              <Typography variant="overline" component="p" sx={{ userSelect: 'none' }}>Local storage is empty</Typography>
            </Box>
          )}
          {!!localUsage && <PieChart
            series={[
              {
                innerRadius: 0,
                outerRadius: 80,
                cx: 125,
                data: [{ id: 'local', label: 'Local', value: localUsage, color: '#72CCFF' }],
                valueFormatter: item => `${(item.value).toFixed(2)} MB`,
              },
              {
                innerRadius: 100,
                outerRadius: 120,
                cx: 125,
                data: localDetails,
                valueFormatter: item => `${(item.value).toFixed(2)} MB`,
              },
            ]}
            width={256}
            height={300}
            hideLegend
            sx={{ mx: 'auto' }}
          />}
        </Paper>
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <Paper sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', p: 2 }}>
          <Typography variant='overline' gutterBottom sx={{ alignSelf: 'start', userSelect: 'none' }}>Cloud Storage</Typography>
          {isCloudLoading && (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: 300, gap: 2 }}>
              <CircularProgress disableShrink />
            </Box>
          )}
          {sessionReady && !user && (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: 300, gap: 2 }}>
              <Login sx={{ width: 64, height: 64, fontSize: 64 }} />
              <Typography variant="overline" component="p" sx={{ userSelect: 'none' }}>Please login to use cloud storage</Typography>
            </Box>
          )}
          {user && !isCloudLoading && !cloudUsage && (
            <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: 300, gap: 2 }}>
              <Cloud sx={{ width: 64, height: 64, fontSize: 64 }} />
              <Typography variant="overline" component="p" sx={{ userSelect: 'none' }}>Cloud storage is empty</Typography>
            </Box>
          )}
          {!!cloudUsage && <PieChart
            series={[
              {
                innerRadius: 0,
                outerRadius: 80,
                cx: 125,
                data: [{ id: 'cloud', label: 'Cloud', value: cloudUsage, color: '#FFBB28' }],
                valueFormatter: item => `${(item.value).toFixed(2)} MB`,
              },
              {
                innerRadius: 100,
                outerRadius: 120,
                cx: 125,
                data: cloudDetails,
                valueFormatter: item => `${(item.value).toFixed(2)} MB`,
              },
            ]}
            width={256}
            height={300}
            hideLegend
          />}
        </Paper>
      </Grid>
    </Grid>
  );
};
