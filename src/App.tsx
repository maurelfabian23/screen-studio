import React, { useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { EditorView } from './components/EditorView';
import { RecorderView } from './components/RecorderView';
import { RecordingData } from './types/studio';

export const App: React.FC = () => {
  const [recording, setRecording] = useState<RecordingData | null>(null);
  const [exportTrigger, setExportTrigger] = useState<number>(0);

  const handleNewRecording = () => {
    if (recording) {
      URL.revokeObjectURL(recording.screenUrl);
      if (recording.webcamUrl) URL.revokeObjectURL(recording.webcamUrl);
    }
    setRecording(null);
  };

  return (
    <div className="app-shell">
      <div className="titlebar">
        <div className="titlebar-left">
          <div className="titlebar-brand">
            <span className="brand-tri-dots">
              <span />
              <span />
              <span />
            </span>
            <span>Screen Studio</span>
          </div>
          {recording && (
            <button className="btn btn-sm no-drag" onClick={handleNewRecording}>
              <ArrowLeft size={13} />
              Nueva grabación
            </button>
          )}
        </div>

        <div className="titlebar-center">
          {recording ? recording.title : 'Estudio de Captura'}
        </div>

        <div className="titlebar-actions">
          {recording && (
            <button
              className="btn-white-pill no-drag"
              onClick={() => setExportTrigger((n) => n + 1)}
            >
              <Download size={14} />
              Exportar
            </button>
          )}
        </div>
      </div>

      {recording ? (
        <EditorView recording={recording} exportTrigger={exportTrigger} />
      ) : (
        <RecorderView onRecordingComplete={(data) => setRecording(data)} />
      )}
    </div>
  );
};

export default App;
