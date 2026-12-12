"use client"
import dynamic from 'next/dynamic';
import SplashScreen from '../SplashScreen';
import AppDrawerSkeleton from '../AppDrawerSkeleton';

const fallback = <>
  <SplashScreen title="Loading Document" />
  <AppDrawerSkeleton tabs={5} />
</>;

const DocumentEditor = dynamic(() => import('./Editor'), { ssr: false, loading: () => fallback });

const EditDocument: React.FC = () => <DocumentEditor />;

export default EditDocument;