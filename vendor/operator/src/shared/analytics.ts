// Changed by the Ensemble authors, 2026: no analytics host is built in; only the event schema version remains.
export const analyticsSchemaVersion = 'v4';

export interface AnalyticsConfiguration {
  enabled: boolean;
  distinctId: string | null;
  environment: 'development' | 'production';
  appVersion?: string;
  surveys?: boolean;
  seenSurveys?: string[];
}
