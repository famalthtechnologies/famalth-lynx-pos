import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';

class LocalTaxScreen extends StatefulWidget {
  const LocalTaxScreen({super.key});

  @override
  State<LocalTaxScreen> createState() => _LocalTaxScreenState();
}

class _LocalTaxScreenState extends State<LocalTaxScreen> {
  static const _endpoint = '${ApiEndpoints.taxGroups}/local-rules';
  final _details = <String, String>{};
  final _rules = <Map<String, dynamic>>[];
  bool _enabled = false;
  bool _loading = true;
  bool _loaded = false;
  String? _error;
  String _country = '';
  List<Map<String, dynamic>>? _report;
  final _date = DateFormat('yyyy-MM-dd');
  late var _period = DateTimeRange(
    start: DateTime(DateTime.now().year, DateTime.now().month),
    end: DateTime.now(),
  );

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _notify(Object message) {
    if (mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('$message')));
    }
  }

  Future<void> _load() async {
    try {
      final response = await ApiClient.get(_endpoint);
      if (response['success'] != true)
        throw StateError(response['message'] ?? 'Could not load tax settings.');
      final data = response['data'] as Map;
      if (!mounted) return;
      setState(() {
        _loaded = true;
        _error = null;
        _country = data['country']?.toString() ?? '';
        _enabled = data['enabled'] == true;
        for (final key in [
          'region',
          'legal_name',
          'address',
          'registration',
          'invoice_prefix'
        ]) {
          _details[key] = data[key]?.toString() ?? '';
        }
        _details['exempt_customers'] =
            (data['exempt_customers'] as List? ?? []).join(', ');
        _rules
          ..clear()
          ..addAll((data['rules'] as List? ?? [])
              .map((rule) => Map<String, dynamic>.from(rule)));
      });
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    setState(() => _loading = true);
    try {
      final response = await ApiClient.put(_endpoint, {
        ..._details,
        'enabled': _enabled,
        'rules': _rules,
        'exempt_customers': (_details['exempt_customers'] ?? '').split(','),
      });
      if (response['success'] != true)
        throw StateError(response['message'] ?? 'Could not save tax settings.');
      _notify('Outlet tax rules saved.');
    } catch (error) {
      _notify(error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _editRule([int? index]) async {
    final existing = index == null ? null : _rules[index];
    final draft = <String, dynamic>{
      'region': _details['region'],
      'category': '',
      'from': _date.format(DateTime.now()),
      'until': '',
      'treatment': 'TAXABLE',
      'inclusive': false,
      ...?existing,
    };
    final parts = (existing?['components'] as List? ?? [])
        .map((part) => Map<String, dynamic>.from(part))
        .toList();
    final saved = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(builder: (context, refresh) {
        return AlertDialog(
          title: Text(index == null ? 'Add tax rule' : 'Edit tax rule'),
          content: SizedBox(
              width: 600,
              child: SingleChildScrollView(
                  child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _field(draft, 'region', 'Tax region'),
                  _field(
                      draft, 'category', 'Item group (blank for all groups)'),
                  _field(draft, 'from', 'Effective from (YYYY-MM-DD)'),
                  _field(draft, 'until', 'Effective through (optional)'),
                  DropdownButtonFormField<String>(
                    initialValue: draft['treatment'] as String,
                    decoration:
                        const InputDecoration(labelText: 'Tax treatment'),
                    items: const [
                      DropdownMenuItem(
                          value: 'TAXABLE', child: Text('Taxable')),
                      DropdownMenuItem(
                          value: 'ZERO_RATED', child: Text('Zero-rated')),
                      DropdownMenuItem(value: 'EXEMPT', child: Text('Exempt')),
                    ],
                    onChanged: (value) =>
                        refresh(() => draft['treatment'] = value),
                  ),
                  SwitchListTile(
                    title: const Text('Prices include this tax'),
                    value: draft['inclusive'] == true,
                    onChanged: (value) =>
                        refresh(() => draft['inclusive'] = value),
                  ),
                  if (draft['treatment'] == 'TAXABLE') ...[
                    for (final part in parts)
                      Padding(
                        key: ObjectKey(part),
                        padding: const EdgeInsets.only(bottom: 12),
                        child: Row(children: [
                          Expanded(child: _field(part, 'code', 'Code')),
                          const SizedBox(width: 8),
                          Expanded(child: _field(part, 'label', 'Label')),
                          const SizedBox(width: 8),
                          Expanded(child: _field(part, 'rate', 'Rate %')),
                          IconButton(
                              tooltip: 'Remove tax component',
                              onPressed: () =>
                                  refresh(() => parts.remove(part)),
                              icon: const Icon(Icons.remove_circle_outline)),
                        ]),
                      ),
                    TextButton.icon(
                        onPressed: parts.length < 8
                            ? () => refresh(() => parts.add({}))
                            : null,
                        icon: const Icon(Icons.add),
                        label: const Text('Add tax component')),
                  ],
                ],
              ))),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel')),
            FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Apply')),
          ],
        );
      }),
    );
    if (saved != true || !mounted) return;
    draft['components'] = draft['treatment'] == 'TAXABLE' ? parts : [];
    setState(() {
      if (index == null) {
        _rules.add(draft);
      } else {
        _rules[index] = draft;
      }
    });
  }

  Widget _field(Map<String, dynamic> values, String key, String label) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: TextFormField(
        initialValue: values[key]?.toString() ?? '',
        decoration: InputDecoration(labelText: label),
        onChanged: (value) => values[key] = value,
      ),
    );
  }

  Future<void> _loadReport() async {
    setState(() {
      _loading = true;
      _report = null;
    });
    try {
      final response = await ApiClient.get('$_endpoint/report', queryParams: {
        'from': _date.format(_period.start),
        'to': _date.format(_period.end),
      });
      if (response['success'] != true)
        throw StateError(response['message'] ?? 'Could not load tax report.');
      if (mounted)
        setState(() =>
            _report = (response['data'] as List).cast<Map<String, dynamic>>());
    } catch (error) {
      _notify(error);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String _csvCell(Object? value) {
    if (value is num) return value.toString();
    final raw = value?.toString() ?? '';
    final safe = RegExp(r'^\s*[=+\-@]|^[\t\r\n]').hasMatch(raw) ? "'$raw" : raw;
    return '"${safe.replaceAll('"', '""')}"';
  }

  Future<void> _export() async {
    final rows = _report;
    if (rows == null) return;
    const columns = [
      'date',
      'document',
      'number',
      'country',
      'region',
      'currency',
      'category',
      'treatment',
      'rates',
      'base',
      'discount',
      'tax'
    ];
    final csv = [
      columns.join(','),
      ...rows.map((row) => columns.map((key) => _csvCell(row[key])).join(','))
    ].join('\r\n');
    try {
      await FilePicker.saveFile(
        fileName: 'tax-report-${_date.format(_period.start)}.csv',
        bytes: Uint8List.fromList(utf8.encode('\uFEFF$csv')),
      );
    } catch (error) {
      _notify(error);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Outlet Tax Rules and Reports')),
      body: !_loaded
          ? Center(
              child: _loading
                  ? const CircularProgressIndicator()
                  : Text(_error ?? 'Tax settings unavailable.'))
          : Align(
              alignment: Alignment.topCenter,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1000),
                child: ListView(padding: const EdgeInsets.all(24), children: [
                  Text(_country.isEmpty ? 'Outlet country pending' : _country,
                      style: Theme.of(context).textTheme.titleLarge),
                  SwitchListTile(
                    title: const Text('Check checkout against local tax rules'),
                    subtitle: const Text(
                        'Enter the rates checkout should apply. For deliveries, add Tax region followed by a colon and the configured region at the end of the address.'),
                    value: _enabled,
                    onChanged: _loading
                        ? null
                        : (value) => setState(() => _enabled = value),
                  ),
                  _field(_details, 'legal_name', 'Legal business name'),
                  _field(_details, 'address', 'Legal address'),
                  _field(_details, 'region', 'Outlet tax region'),
                  _field(_details, 'registration', 'Tax registration number'),
                  _field(_details, 'invoice_prefix',
                      'Required invoice prefix (optional)'),
                  _field(_details, 'exempt_customers',
                      'Approved exempt customer tax IDs (comma separated)'),
                  for (final (index, rule) in _rules.indexed)
                    ListTile(
                      title: Text('${rule['region']} · ${rule['treatment']}'),
                      subtitle: Text(
                          '${rule['category'].toString().isEmpty ? 'All item groups' : rule['category']} · ${rule['from']}'),
                      onTap: _loading ? null : () => _editRule(index),
                      trailing: IconButton(
                          tooltip: 'Remove rule',
                          icon: const Icon(Icons.delete_outline),
                          onPressed: _loading
                              ? null
                              : () => setState(() => _rules.removeAt(index))),
                    ),
                  Wrap(spacing: 12, runSpacing: 12, children: [
                    OutlinedButton.icon(
                        onPressed: _loading ? null : () => _editRule(),
                        icon: const Icon(Icons.add),
                        label: const Text('Add rule')),
                    FilledButton(
                        onPressed: _loading ? null : _save,
                        child: const Text('Save rules')),
                  ]),
                  const Divider(height: 40),
                  Text('Tax report',
                      style: Theme.of(context).textTheme.titleLarge),
                  const Text(
                      'Includes sales checked against local rules and their credit notes.'),
                  Wrap(spacing: 12, runSpacing: 12, children: [
                    OutlinedButton(
                        onPressed: _loading
                            ? null
                            : () async {
                                final range = await showDateRangePicker(
                                    context: context,
                                    firstDate: DateTime(2000),
                                    lastDate: DateTime.now(),
                                    initialDateRange: _period);
                                if (range != null && mounted)
                                  setState(() {
                                    _period = range;
                                    _report = null;
                                  });
                              },
                        child: Text(
                            '${_date.format(_period.start)} to ${_date.format(_period.end)}')),
                    FilledButton(
                        onPressed: _loading ? null : _loadReport,
                        child: const Text('Run report')),
                    OutlinedButton(
                        onPressed: _report == null || _loading ? null : _export,
                        child: const Text('Export CSV')),
                  ]),
                  if (_report case final rows?) ...[
                    const SizedBox(height: 12),
                    Text('${rows.length} entries'),
                    for (final row in rows.take(100))
                      ListTile(
                        title: Text(
                            '${row['number']} · ${row['region']} · ${row['treatment']}'),
                        subtitle: Text(
                            '${row['date']} · ${row['category']} ${row['rates']}'),
                        trailing: Text('${row['currency']} ${row['tax']}'),
                      ),
                    if (rows.length > 100)
                      const Text('Export CSV to see all entries.'),
                  ],
                ]),
              ),
            ),
    );
  }
}
