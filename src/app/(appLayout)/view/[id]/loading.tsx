import AppDrawerSkeleton from '@/components/AppDrawerSkeleton'
import SplashScreen from '@/components/SplashScreen'

const page = () => <>
  <SplashScreen title='Loading Document' />
  <AppDrawerSkeleton tabs={4} />
</>

export default page;