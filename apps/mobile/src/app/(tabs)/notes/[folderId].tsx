import { useLocalSearchParams } from 'expo-router';
import { FolderView } from '../../../components/FolderView';

export default function NotesFolder() {
  const { folderId } = useLocalSearchParams<{ folderId: string }>();
  return <FolderView folderId={folderId} />;
}
