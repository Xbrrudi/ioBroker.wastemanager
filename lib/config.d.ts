declare namespace ioBroker {
    interface AdapterConfig {
        bins: { id: string; name: string; keywords: string; enabled: boolean; color: string }[];
        icsText: string;
        icsSource: 'file' | 'url';
        icsUrl: string;
        icsRefreshMinutes: number;
        manualEntries: string | object[];
        autoCleanup: boolean;
        retentionDays: number;
        daysBefore: number;
        hideHour: number;
    }
}
