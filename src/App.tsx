import React, { useState } from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import { EditorView } from './components/EditorView';
import { RecorderView } from './components/RecorderView';
import { RecordingData } from './types/studio';

export const App: React.FC = () => {
  const [recording, setRecording] = useState<RecordingData | null>(null);
  const [exportTrigger, setExportTrigger] = useState<number>(0);
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);

  const handleNewRecording = () => {
    if (recording) {
      URL.revokeObjectURL(recording.screenUrl);
      if (recording.webcamUrl) URL.revokeObjectURL(recording.webcamUrl);
    }
    setConfirmDiscard(false);
    setRecording(null);
  };

  return (
    <div className="app-shell">
      <div className="titlebar">
        <div className="titlebar-left">
          <div className="titlebar-brand">
            <span className="brand-tri-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <span>Screen Studio</span>
          </div>
          {recording && !confirmDiscard && (
            <button
              type="button"
              className="btn btn-sm no-drag"
              onClick={() => setConfirmDiscard(true)}
            >
              <ArrowLeft size={13} />
              Nueva grabación
            </button>
          )}
          {recording && confirmDiscard && (
            <div className="confirm-inline-bar no-drag" role="alert">
              <span>¿Descartar grabación?</span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={handleNewRecording}
              >
                Descartar
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setConfirmDiscard(false)}
              >
                Cancelar
              </button>
            </div>
          )}
        </div>

        <div className="titlebar-center">
          {recording ? recording.title : 'Estudio de captura'}
        </div>

        <div className="titlebar-actions">
          {recording && (
            <button
              type="button"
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
