import React from 'react';
import type { BtpAppState, UserRole } from '../types/btp';
import { ProjectMediaDocumentsWorkspace } from '../components/media/ProjectMediaDocumentsWorkspace';

interface DocumentsPageProps {
  state: BtpAppState;
  organizationId: string;
  onUpdateState: (updater: (prev: BtpAppState) => BtpAppState) => void;
  currentUserName: string;
  currentUserRole: UserRole;
}

export const DocumentsPage: React.FC<DocumentsPageProps> = ({
  state,
  organizationId,
  onUpdateState,
  currentUserName,
  currentUserRole,
}) => {
  return (
    <ProjectMediaDocumentsWorkspace
      state={state}
      organizationId={organizationId}
      onUpdateState={onUpdateState}
      currentUserName={currentUserName}
      currentUserRole={currentUserRole}
    />
  );
};
