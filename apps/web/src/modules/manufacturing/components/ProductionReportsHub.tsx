import React from 'react';
import { ProductionReportsHubView } from './ProductionReportsHubView';

interface ReportsProps {
  onNavigate: (view: string, param?: any) => void;
  showToast: (msg: string) => void;
}

export const ProductionReportsHub: React.FC<ReportsProps> = ({
  onNavigate,
  showToast,
}) => {
  return <ProductionReportsHubView onNavigate={onNavigate} showToast={showToast} />;
};
