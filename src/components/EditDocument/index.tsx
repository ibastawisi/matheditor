"use client"
import dynamic from 'next/dynamic';
import SplashScreen from '../SplashScreen';
import AppDrawerSkeleton from '../AppDrawerSkeleton';

const fallback = <>
  <AppDrawerSkeleton tabs={5} />
  <SplashScreen title="Loading Document" />
</>;

const DocumentEditor = dynamic(() => import('./Editor'), { ssr: false, loading: () => fallback });

const EditDocument: React.FC = () => <DocumentEditor />;

export default EditDocument;