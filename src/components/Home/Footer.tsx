import { Cached } from '@mui/icons-material';
import { Box, Typography, Link, IconButton } from '@mui/material';
import RouterLink from "next/link";
import packageJson from '../../../package.json';
const Footer: React.FC = () => {
  const version = packageJson.version;
  const commitHash: string | undefined = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA;
  const href = `https://github.com/ibastawisi/matheditor${commitHash ? '/commit/' + commitHash.substring(0, 7) : '/'}`;

  return (
    <Box component="footer" sx={{ display: "flex", displayPrint: "none", mt: "auto", py: 1, gap: 1, zIndex: 1000 }}>
      <Typography variant="button" component={Link} href={href} target="_blank" sx={{ textDecoration: "none", display: "flex", alignItems: "center" }}>
        v{version} {commitHash?.substring(0, 7)}
      </Typography>
      <IconButton size="small" sx={{ width: 24, height: 24 }} aria-label="Check for updates" data-check-for-updates>
        <Cached />
      </IconButton>
      <Typography variant="button">
        <Link component={RouterLink} prefetch={false} href="/privacy" sx={{ textDecoration: "none" }}>Privacy Policy</Link>
      </Typography>
    </Box>
  )
}

export default Footer;