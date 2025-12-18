import { useCallback, useEffect, useState } from 'react';
import './App.css';

const API_BASE = import.meta.env.VITE_API_BASE ?? 'http://localhost:3000';
const log = (...args: unknown[]) => console.log('[frontend]', ...args);

const PRINTER_KEY = 'preferredPrinter';

interface PaymentResult {
  id: string;
  status: 'succeeded';
  cardBrand?: string;
}

interface PrintJobResponse {
  documentName: string;
  receiptText: string;
  printerCommands: string;
  printerId: string;
  printerDisplayName: string;
}

type BackendPrinter = {
  printerId: string;
  kioskUUID?: string | null;
  templateId?: string | null;
  displayName?: string | null;
  status: string;
  updatedAt?: string;
};

const simulatePayment = async (): Promise<PaymentResult> => {
  await new Promise(resolve => setTimeout(resolve, 1000));
  return {
    id: `PAY-${Date.now()}`,
    status: 'succeeded',
    cardBrand: 'VISA'
  };
};

const App = () => {
  const [printers, setPrinters] = useState<string[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(() => localStorage.getItem(PRINTER_KEY) ?? '');
  const [backendPrinters, setBackendPrinters] = useState<BackendPrinter[]>([]);
  const [selectedBackendPrinter, setSelectedBackendPrinter] = useState('');
  const [templateId, setTemplateId] = useState('SSPT');
  const [displayName, setDisplayName] = useState('KIOSK 1');
  const [kioskUUID, setKioskUUID] = useState('KIOSK-UUID-001');
  const [status, setStatus] = useState('Start JSPrintManager client to get started.');
  const [preview, setPreview] = useState('Receipt preview will appear here once a payment completes.');
  const [jspmReady, setJspmReady] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [lastPaymentId, setLastPaymentId] = useState<string | null>(null);

  const refreshPrinters = useCallback(async () => {
    if (!window.JSPM) {
      setStatus('JSPrintManager script is not loaded.');
      return;
    }
    try {
      log('Requesting printers from JSPrintManager.');
      const printerInfo = await window.JSPM.JSPrintManager.getPrinters();
      console.log("Printer info: ", printerInfo)
      const names = printerInfo.map(printer => printer);
      console.log("Names: ", names)
      setPrinters(names);
      const stored = localStorage.getItem(PRINTER_KEY);
      if (names.length) {
        if (stored && names.includes(stored)) {
          setSelectedPrinter(stored);
        } else if (!selectedPrinter || !names.includes(selectedPrinter)) {
          setSelectedPrinter(names[0]);
          localStorage.setItem(PRINTER_KEY, names[1]);
        }
      } else {
        setSelectedPrinter('');
        localStorage.removeItem(PRINTER_KEY);
      }
      log('Printer list updated', { names });
      setStatus(`Loaded ${names.length} printer(s).`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log('Failed to load printers', message);
      setStatus(`Unable to list printers: ${message}`);
    }
  }, [selectedPrinter]);

  const fetchBackendPrinters = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/printers`);
      const data = await response.json();
      setBackendPrinters(data);
      if (!selectedBackendPrinter && data.length) {
        setSelectedBackendPrinter(data[0].printerId);
      }
      log('Fetched backend printers', data);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(`Unable to fetch enrolled printers: ${message}`);
    }
  }, [selectedBackendPrinter]);

    //connecting jspm 
  useEffect(() => {
    if (!window.JSPM) {
      setStatus('JSPrintManager script is missing. Check index.html.');
      return;
    }

    window.JSPM.JSPrintManager.auto_reconnect = true;
    log('Starting JSPrintManager connection...');
    window.JSPM.JSPrintManager.start()
      .then(() => {
        setJspmReady(true);
        setStatus('Connected to JSPrintManager.');
        log('Connected to JSPrintManager.');
        refreshPrinters();
      })
      .catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        log('Failed to connect to JSPrintManager', message);
        setStatus(`Cannot connect to JSPrintManager: ${message}`);
      });
  }, [refreshPrinters]);

  useEffect(() => {
    fetchBackendPrinters();
  }, [fetchBackendPrinters]);

  const handleEnrollPrinter = async () => {
    if (!selectedPrinter) {
      setStatus('Select a local printer before enrolling.');
      return;
    }
    try {
      const response = await fetch(`${API_BASE}/printers/enroll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printerId: selectedPrinter, kioskUUID })
      });
      if (!response.ok) {
        throw new Error('Failed to enroll printer.');
      }
      setStatus(`Printer ${selectedPrinter} enrolled.`);
      await fetchBackendPrinters();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(`Enrollment failed: ${message}`);
    }
  };

  const handleActivatePrinter = async () => {
    if (!selectedBackendPrinter) {
      setStatus('Select a backend printer to activate.');
      return;
    }
    try {
      const response = await fetch(`${API_BASE}/printers/${encodeURIComponent(selectedBackendPrinter)}/activate`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ templateId, displayName })
      });
      if (!response.ok) {
        throw new Error('Failed to activate printer.');
      }
      setStatus(`Printer ${selectedBackendPrinter} activated for template ${templateId}.`);
      await fetchBackendPrinters();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(`Activation failed: ${message}`);
    }
  };

  const requestPrintJob = useCallback(
    async (payment: PaymentResult): Promise<PrintJobResponse> => {
      log('Requesting print job from backend', {
        paymentId: payment.id,
        templateId,
        kioskUUID
      });
      const response = await fetch(`${API_BASE}/printjobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: payment.id,
          templateId,
          uuid: kioskUUID
        })
      });
      console.log('Response: ', response)
      if (!response.ok) {
        throw new Error('Backend could not create a print job.');
      }
      const data = await response.json();
      log('Print job payload received', data);
      return data;
    },
    [templateId, kioskUUID]
  );

  const sendToPrinter = useCallback(async (printerName: string, printerCommands: string) => {
    if (!window.JSPM) {
      throw new Error('JSPrintManager is not available.');
    }
    if (!printerName) {
      throw new Error('Printer name missing.');
    }
    // log('Sending job to printer', { printer: printerName });
    // console.log("printer commands: ", printerCommands)
    const cpj = new window.JSPM.ClientPrintJob();
    cpj.clientPrinter = new window.JSPM.InstalledPrinter(printerName);
    cpj.printerCommands = printerCommands;
    cpj.formatID = window.JSPM.FileSourceType.Text;

    console.log("Client Printer: ", cpj.clientPrinter)
    console.log("Printer Commands: ", cpj.printerCommands)
    console.log("Format Id: ", cpj.formatID)

    try {
        const res = await cpj.sendToClient();
        console.log("Printer response: ", res);  // Check the response for any error or success message
        return res;
    } catch (error) {
        log('Error sending print job:', error);
        throw new Error('Failed to send print job to client');
    }
    // const res = await cpj.sendToClient();
    // console.log("Printer response: ", res)
  }, []);

  const handlePaymentAndPrint = async () => {
    if (!jspmReady) {
      setStatus('Connect JSPrintManager before printing.');
      return;
    }
    setProcessing(true);
    setStatus('Processing payment...');
    setLastPaymentId(null);
    try {
      const payment = await simulatePayment();
      log('Payment simulation complete', payment);
      setLastPaymentId(payment.id);
      setStatus('Payment approved. Generating receipt...');
      const job = await requestPrintJob(payment);
      console.log("JOb: ", job)
      setPreview(job.receiptText);
      setStatus(`Sending receipt to printer ${job.printerDisplayName}...`);
      setSelectedPrinter(job.printerId);
      localStorage.setItem(PRINTER_KEY, job.printerId);
      await sendToPrinter(job.printerId, job.printerCommands);
      setStatus('Receipt sent. Check your POS printer.');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log('Payment/print workflow failed', message);
      setStatus(`Error: ${message}`);
    } finally {
      log('Payment workflow finished');
      setProcessing(false);
    }
  };

//   const testCommand = `\x1B@                 POS LAB
// Kiosk #01
// ------------------------------------------
// Cashier: Demo Cashier
// Date: 18/12/2025, 4:29:23 pm
// ------------------------------------------
// Item                                 Total
// 1 x Espresso (12oz)                  $3.25
// 1 x Breakfast Sandwich               $5.95
// 2 x Blueberry Muffin                 $4.20
// 1 x Bottled Water                    $1.25
// ------------------------------------------
// Subtotal                            $14.65
// Tax                                  $1.21
// TOTAL                               $15.86
// Paid via                              CARD
// ------------------------------------------
//     Thank you for shopping with us!`


//   const rawPrintingTest = async () => {

//     const res = await sendToPrinter("HP LaserJet Pro MFP M126nw", testCommand)

//     console.log("Raw test Res: ", res)
//   } 

// //   rawPrintingTest()

  return (
    <main className="app-shell">
      <header>
        <h1>POS Payment &amp; Receipt Test</h1>
        <p>
          This page mimics the legacy .NET enrollment → admin mapping → payment printing flow using React + Node + JSPrintManager.
        </p>
      </header>

      <section className="panel">
        <h2>Local printer</h2>
        <label>
          <span>Installed device</span>
          <select
            value={selectedPrinter}
            onChange={event => {
              const value = event.target.value;
              setSelectedPrinter(value);
              localStorage.setItem(PRINTER_KEY, value);
              log('User selected printer', { printer: value });
            }}
            disabled={!jspmReady}
          >
            {printers.map(printer => (
              <option key={printer} value={printer}>
                {printer}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Kiosk UUID</span>
          <input value={kioskUUID} onChange={event => setKioskUUID(event.target.value)} />
        </label>
        <div className="panel-actions">
          <button type="button" onClick={refreshPrinters} disabled={!jspmReady}>
            Refresh printers
          </button>
          <button type="button" onClick={handleEnrollPrinter} disabled={!jspmReady}>
            Enroll selected printer
          </button>
        </div>
        <p className="meta">
          Enrollment sends the printer id + kiosk UUID to the Node backend, just like the legacy .NET service did.
        </p>
      </section>

      <section className="panel">
        <h2>Admin mapping (simulated)</h2>
        <div className="panel-actions">
          <button type="button" onClick={fetchBackendPrinters}>
            Refresh enrolled printers
          </button>
        </div>
        <label>
          <span>Backend printer</span>
          <select value={selectedBackendPrinter} onChange={event => setSelectedBackendPrinter(event.target.value)}>
            <option value="">None</option>
            {backendPrinters.map(printer => (
              <option key={printer.printerId} value={printer.printerId}>
                {printer.printerId} ({printer.status})
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Template ID</span>
          <input value={templateId} onChange={event => setTemplateId(event.target.value)} />
        </label>
        <label>
          <span>Display name</span>
          <input value={displayName} onChange={event => setDisplayName(event.target.value)} />
        </label>
        <button type="button" onClick={handleActivatePrinter} disabled={!selectedBackendPrinter}>
          Activate mapping
        </button>
        <p className="meta">
          Activation mirrors the admin console: map template → printer → display name and mark status active.
        </p>
      </section>

      <section className="panel">
        <h2>Payment simulation</h2>
        <p>Click the button to simulate a payment. The backend returns the print job for the mapped template/printer.</p>
        <button type="button" onClick={handlePaymentAndPrint} disabled={!jspmReady || processing}>
          {processing ? 'Processing payment...' : 'Complete payment & print'}
        </button>
        {lastPaymentId ? <p className="meta">Last payment id: {lastPaymentId}</p> : null}
      </section>

      <section className="panel">
        <h2>Status</h2>
        <p className="status">{status}</p>
      </section>

      <section className="panel">
        <h2>Receipt preview</h2>
        <pre className="preview">{preview}</pre>
      </section>
    </main>
  );
};

export default App;
