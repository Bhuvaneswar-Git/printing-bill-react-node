declare global {
  interface Window {
    JSPM?: {
      JSPrintManager: {
        auto_reconnect: boolean;
        start(): Promise<void>;
        getPrinters(): Promise<Array<{ name: string }>>;
      };
      ClientPrintJob: new () => {
        clientPrinter: InstalledPrinter;
        printerCommands: string;
        formatID: number;
        sendToClient(): Promise<void>;
      };
      InstalledPrinter: new (printerName: string) => {
        name: string;
        isDefault: boolean;
      };
      UserSelectedPrinter: new () => unknown;
      FileSourceType: {
        Text: number;
      };
    };
  }
}

export {};
