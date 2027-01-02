import * as migration_20250929_111647 from './20250929_111647';
import * as migration_20260731_233708_domain_model from './20260731_233708_domain_model';
import * as migration_20260801_001515_schema_v2 from './20260801_001515_schema_v2';
import * as migration_20260801_015853_snapshot_counts_fx_observed from './20260801_015853_snapshot_counts_fx_observed';
import * as migration_20260801_075220_auth_approval_gate from './20260801_075220_auth_approval_gate';
import * as migration_20260801_123007_tenancy from './20260801_123007_tenancy';
import * as migration_20260804_082151_holding_account_optional from './20260804_082151_holding_account_optional';
import * as migration_20260804_144924_research_quote_symbol from './20260804_144924_research_quote_symbol';
import * as migration_20260804_154800_research_scenarios from './20260804_154800_research_scenarios';
import * as migration_20260804_171655_policies from './20260804_171655_policies';
import * as migration_20260804_211500_checklist_templates from './20260804_211500_checklist_templates';
import * as migration_20260805_090000_research_revision_reason from './20260805_090000_research_revision_reason';
import * as migration_20260805_120000_alerts_buy_zones from './20260805_120000_alerts_buy_zones';
import * as migration_20260806_160552_api_keys from './20260806_160552_api_keys';
import * as migration_20260806_192409_api_key_usage from './20260806_192409_api_key_usage';
import * as migration_20260807_100123_api_key_grant_txn from './20260807_100123_api_key_grant_txn';
import * as migration_20260807_101303_api_key_grant_client from './20260807_101303_api_key_grant_client';
import * as migration_20260812_090000_close_archived_account_holdings from './20260812_090000_close_archived_account_holdings';
import * as migration_20260812_094012_kfi_105_holding_lifecycle from './20260812_094012_kfi_105_holding_lifecycle';
import * as migration_20260812_141500_kfi_39_liability_kind from './20260812_141500_kfi_39_liability_kind';
import * as migration_20261016_143711_prices_fx_checked_at from './20261016_143711_prices_fx_checked_at';
import * as migration_20261017_062209_open_registration from './20261017_062209_open_registration';
import * as migration_20261018_150000_drop_non_positive_crossing_alerts from './20261018_150000_drop_non_positive_crossing_alerts';
import * as migration_20261205_202137_payload_3_90 from './20261205_202137_payload_3_90';
import * as migration_20261216_233052_drop_login_lock from './20261216_233052_drop_login_lock';
import * as migration_20261216_235413_artifact_original_filename from './20261216_235413_artifact_original_filename';
import * as migration_20261218_105445_artifact_original_filename_backfill from './20261218_105445_artifact_original_filename_backfill';
import * as migration_20261218_121016_user_settings_time_zone from './20261218_121016_user_settings_time_zone';
import * as migration_20261218_121833_drop_redundant_market_indexes from './20261218_121833_drop_redundant_market_indexes';
import * as migration_20261218_122224_stock_splits from './20261218_122224_stock_splits';
import * as migration_20261218_133048_mcp_request_id from './20261218_133048_mcp_request_id';
import * as migration_20261221_093000_social_identities from './20261221_093000_social_identities';
import * as migration_20261224_133559_events_request_id from './20261224_133559_events_request_id';
import * as migration_20261224_152712_calendar_links from './20261224_152712_calendar_links';
import * as migration_20261224_165708_allocation_targets from './20261224_165708_allocation_targets';
import * as migration_20261224_171132_transactions from './20261224_171132_transactions';
import * as migration_20261224_172500_calendar_links_owner from './20261224_172500_calendar_links_owner';
import * as migration_20261224_181818_market_history from './20261224_181818_market_history';
import * as migration_20261226_210345_split_ratios from './20261226_210345_split_ratios';
import * as migration_20261226_224444_exposure from './20261226_224444_exposure';
import * as migration_20261226_233112_dividends from './20261226_233112_dividends';
import * as migration_20261227_001850_two_step from './20261227_001850_two_step';
import * as migration_20261227_233514_price_history from './20261227_233514_price_history';
import * as migration_20261228_001444_price_history_payouts from './20261228_001444_price_history_payouts';
import * as migration_20261231_151441_fund_contents from './20261231_151441_fund_contents';
import * as migration_20270101_075705_push_devices from './20270101_075705_push_devices';
import * as migration_20270101_160052_import_memory from './20270101_160052_import_memory';
import * as migration_20270101_175001_drift_points from './20270101_175001_drift_points';
import * as migration_20270101_185528_event_repeats from './20270101_185528_event_repeats';
import * as migration_20270101_191243_transaction_tax_withheld from './20270101_191243_transaction_tax_withheld';
import * as migration_20270102_070815_email_language from './20270102_070815_email_language';
import * as migration_20270102_104840_summary_and_drift_emails from './20270102_104840_summary_and_drift_emails';

export const migrations = [
  {
    up: migration_20250929_111647.up,
    down: migration_20250929_111647.down,
    name: '20250929_111647',
  },
  {
    up: migration_20260731_233708_domain_model.up,
    down: migration_20260731_233708_domain_model.down,
    name: '20260731_233708_domain_model',
  },
  {
    up: migration_20260801_001515_schema_v2.up,
    down: migration_20260801_001515_schema_v2.down,
    name: '20260801_001515_schema_v2',
  },
  {
    up: migration_20260801_015853_snapshot_counts_fx_observed.up,
    down: migration_20260801_015853_snapshot_counts_fx_observed.down,
    name: '20260801_015853_snapshot_counts_fx_observed',
  },
  {
    up: migration_20260801_075220_auth_approval_gate.up,
    down: migration_20260801_075220_auth_approval_gate.down,
    name: '20260801_075220_auth_approval_gate',
  },
  {
    up: migration_20260801_123007_tenancy.up,
    down: migration_20260801_123007_tenancy.down,
    name: '20260801_123007_tenancy',
  },
  {
    up: migration_20260804_082151_holding_account_optional.up,
    down: migration_20260804_082151_holding_account_optional.down,
    name: '20260804_082151_holding_account_optional',
  },
  {
    up: migration_20260804_144924_research_quote_symbol.up,
    down: migration_20260804_144924_research_quote_symbol.down,
    name: '20260804_144924_research_quote_symbol',
  },
  {
    up: migration_20260804_154800_research_scenarios.up,
    down: migration_20260804_154800_research_scenarios.down,
    name: '20260804_154800_research_scenarios',
  },
  {
    up: migration_20260804_171655_policies.up,
    down: migration_20260804_171655_policies.down,
    name: '20260804_171655_policies',
  },
  {
    up: migration_20260804_211500_checklist_templates.up,
    down: migration_20260804_211500_checklist_templates.down,
    name: '20260804_211500_checklist_templates',
  },
  {
    up: migration_20260805_090000_research_revision_reason.up,
    down: migration_20260805_090000_research_revision_reason.down,
    name: '20260805_090000_research_revision_reason',
  },
  {
    up: migration_20260805_120000_alerts_buy_zones.up,
    down: migration_20260805_120000_alerts_buy_zones.down,
    name: '20260805_120000_alerts_buy_zones',
  },
  {
    up: migration_20260806_160552_api_keys.up,
    down: migration_20260806_160552_api_keys.down,
    name: '20260806_160552_api_keys',
  },
  {
    up: migration_20260806_192409_api_key_usage.up,
    down: migration_20260806_192409_api_key_usage.down,
    name: '20260806_192409_api_key_usage',
  },
  {
    up: migration_20260807_100123_api_key_grant_txn.up,
    down: migration_20260807_100123_api_key_grant_txn.down,
    name: '20260807_100123_api_key_grant_txn',
  },
  {
    up: migration_20260807_101303_api_key_grant_client.up,
    down: migration_20260807_101303_api_key_grant_client.down,
    name: '20260807_101303_api_key_grant_client',
  },
  {
    up: migration_20260812_090000_close_archived_account_holdings.up,
    down: migration_20260812_090000_close_archived_account_holdings.down,
    name: '20260812_090000_close_archived_account_holdings',
  },
  {
    up: migration_20260812_094012_kfi_105_holding_lifecycle.up,
    down: migration_20260812_094012_kfi_105_holding_lifecycle.down,
    name: '20260812_094012_kfi_105_holding_lifecycle',
  },
  {
    up: migration_20260812_141500_kfi_39_liability_kind.up,
    down: migration_20260812_141500_kfi_39_liability_kind.down,
    name: '20260812_141500_kfi_39_liability_kind',
  },
  {
    up: migration_20261016_143711_prices_fx_checked_at.up,
    down: migration_20261016_143711_prices_fx_checked_at.down,
    name: '20261016_143711_prices_fx_checked_at',
  },
  {
    up: migration_20261017_062209_open_registration.up,
    down: migration_20261017_062209_open_registration.down,
    name: '20261017_062209_open_registration',
  },
  {
    up: migration_20261018_150000_drop_non_positive_crossing_alerts.up,
    down: migration_20261018_150000_drop_non_positive_crossing_alerts.down,
    name: '20261018_150000_drop_non_positive_crossing_alerts',
  },
  {
    up: migration_20261205_202137_payload_3_90.up,
    down: migration_20261205_202137_payload_3_90.down,
    name: '20261205_202137_payload_3_90',
  },
  {
    up: migration_20261216_233052_drop_login_lock.up,
    down: migration_20261216_233052_drop_login_lock.down,
    name: '20261216_233052_drop_login_lock',
  },
  {
    up: migration_20261216_235413_artifact_original_filename.up,
    down: migration_20261216_235413_artifact_original_filename.down,
    name: '20261216_235413_artifact_original_filename',
  },
  {
    up: migration_20261218_105445_artifact_original_filename_backfill.up,
    down: migration_20261218_105445_artifact_original_filename_backfill.down,
    name: '20261218_105445_artifact_original_filename_backfill',
  },
  {
    up: migration_20261218_121016_user_settings_time_zone.up,
    down: migration_20261218_121016_user_settings_time_zone.down,
    name: '20261218_121016_user_settings_time_zone',
  },
  {
    up: migration_20261218_121833_drop_redundant_market_indexes.up,
    down: migration_20261218_121833_drop_redundant_market_indexes.down,
    name: '20261218_121833_drop_redundant_market_indexes',
  },
  {
    up: migration_20261218_122224_stock_splits.up,
    down: migration_20261218_122224_stock_splits.down,
    name: '20261218_122224_stock_splits',
  },
  {
    up: migration_20261218_133048_mcp_request_id.up,
    down: migration_20261218_133048_mcp_request_id.down,
    name: '20261218_133048_mcp_request_id',
  },
  {
    up: migration_20261221_093000_social_identities.up,
    down: migration_20261221_093000_social_identities.down,
    name: '20261221_093000_social_identities',
  },
  {
    up: migration_20261224_133559_events_request_id.up,
    down: migration_20261224_133559_events_request_id.down,
    name: '20261224_133559_events_request_id',
  },
  {
    up: migration_20261224_152712_calendar_links.up,
    down: migration_20261224_152712_calendar_links.down,
    name: '20261224_152712_calendar_links',
  },
  {
    up: migration_20261224_165708_allocation_targets.up,
    down: migration_20261224_165708_allocation_targets.down,
    name: '20261224_165708_allocation_targets',
  },
  {
    up: migration_20261224_171132_transactions.up,
    down: migration_20261224_171132_transactions.down,
    name: '20261224_171132_transactions',
  },
  {
    up: migration_20261224_172500_calendar_links_owner.up,
    down: migration_20261224_172500_calendar_links_owner.down,
    name: '20261224_172500_calendar_links_owner',
  },
  {
    up: migration_20261224_181818_market_history.up,
    down: migration_20261224_181818_market_history.down,
    name: '20261224_181818_market_history',
  },
  {
    up: migration_20261226_210345_split_ratios.up,
    down: migration_20261226_210345_split_ratios.down,
    name: '20261226_210345_split_ratios',
  },
  {
    up: migration_20261226_224444_exposure.up,
    down: migration_20261226_224444_exposure.down,
    name: '20261226_224444_exposure',
  },
  {
    up: migration_20261226_233112_dividends.up,
    down: migration_20261226_233112_dividends.down,
    name: '20261226_233112_dividends',
  },
  {
    up: migration_20261227_001850_two_step.up,
    down: migration_20261227_001850_two_step.down,
    name: '20261227_001850_two_step',
  },
  {
    up: migration_20261227_233514_price_history.up,
    down: migration_20261227_233514_price_history.down,
    name: '20261227_233514_price_history',
  },
  {
    up: migration_20261228_001444_price_history_payouts.up,
    down: migration_20261228_001444_price_history_payouts.down,
    name: '20261228_001444_price_history_payouts',
  },
  {
    up: migration_20261231_151441_fund_contents.up,
    down: migration_20261231_151441_fund_contents.down,
    name: '20261231_151441_fund_contents',
  },
  {
    up: migration_20270101_075705_push_devices.up,
    down: migration_20270101_075705_push_devices.down,
    name: '20270101_075705_push_devices',
  },
  {
    up: migration_20270101_160052_import_memory.up,
    down: migration_20270101_160052_import_memory.down,
    name: '20270101_160052_import_memory',
  },
  {
    up: migration_20270101_175001_drift_points.up,
    down: migration_20270101_175001_drift_points.down,
    name: '20270101_175001_drift_points',
  },
  {
    up: migration_20270101_185528_event_repeats.up,
    down: migration_20270101_185528_event_repeats.down,
    name: '20270101_185528_event_repeats',
  },
  {
    up: migration_20270101_191243_transaction_tax_withheld.up,
    down: migration_20270101_191243_transaction_tax_withheld.down,
    name: '20270101_191243_transaction_tax_withheld',
  },
  {
    up: migration_20270102_070815_email_language.up,
    down: migration_20270102_070815_email_language.down,
    name: '20270102_070815_email_language',
  },
  {
    up: migration_20270102_104840_summary_and_drift_emails.up,
    down: migration_20270102_104840_summary_and_drift_emails.down,
    name: '20270102_104840_summary_and_drift_emails'
  },
];
