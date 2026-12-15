import 'package:flutter/material.dart';
import 'package:syncfusion_flutter_charts/charts.dart';
import '../../core/api/api_client.dart';
import '../../widgets/outlet_switch_otp_dialog.dart';
import '../../core/currency/currency_service.dart';
import '../../core/navigation/home_route_helper.dart';

class OverallPropertiesDashboardScreen extends StatefulWidget {
  const OverallPropertiesDashboardScreen({super.key});

  @override
  State<OverallPropertiesDashboardScreen> createState() =>
      _OverallPropertiesDashboardScreenState();
}

class _OverallPropertiesDashboardScreenState
    extends State<OverallPropertiesDashboardScreen> {
  String _selectedPeriod = 'today'; // yesterday, today, week, month
  bool _isLoading = true;
  bool _isSwitching = false;
  String? _errorMessage;

  Map<String, dynamic> _summary = {
    'pos_sale': 0.0,
    'online_sale': 0.0,
    'total_sale': 0.0,
    'bill_count': 0,
    'client_count': 0,
    'outlet_count': 0,
  };
  List<Map<String, dynamic>> _outlets = [];

  static const _purple = Color(0xFF6D28D9);
  static const _bgLavender = Color(0xFFF6F2FA);
  static const List<Color> _palette = [
    Color(0xFF7C3AED),
    Color(0xFF2563EB),
    Color(0xFF10B981),
    Color(0xFFF59E0B),
    Color(0xFFEC4899),
    Color(0xFF06B6D4),
    Color(0xFF6366F1),
    Color(0xFFEF4444),
  ];

  @override
  void initState() {
    super.initState();
    _loadData();
  }

  Future<void> _loadData() async {
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });
    try {
      final res = await ApiClient.get(
        '/api/inventory/stock-transfers/overall-outlets?period=$_selectedPeriod',
      );
      if (!mounted) return;
      if (res != null && res['success'] == true && res['data'] is Map) {
        final data = Map<String, dynamic>.from(res['data']);
        final rawSummary = data['summary'] is Map
            ? Map<String, dynamic>.from(data['summary'])
            : <String, dynamic>{};
        final rawOutlets = data['outlets'] is List
            ? (data['outlets'] as List)
                .map((e) => Map<String, dynamic>.from(e as Map))
                .toList()
            : <Map<String, dynamic>>[];

        setState(() {
          _summary = rawSummary;
          _outlets = rawOutlets;
          _isLoading = false;
        });
      } else {
        setState(() {
          _errorMessage = res?['message']?.toString() ?? 'Failed to load properties';
          _isLoading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _errorMessage = e.toString();
        _isLoading = false;
      });
    }
  }

  double _num(dynamic v) => double.tryParse(v?.toString() ?? '0') ?? 0.0;

  Future<void> _directLoginToOutlet(Map<String, dynamic> outlet) async {
    if (_isSwitching) return;
    final bool isCurrent = outlet['is_current'] == true;
    final outletId = outlet['outlet_id'];
    final outletName = (outlet['outlet_name'] ?? 'Outlet').toString();
    final outletCode = (outlet['outlet_code'] ?? '').toString();

    if (isCurrent) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('You are already logged into $outletName ($outletCode).')),
      );
      return;
    }

    setState(() => _isSwitching = true);
    try {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Checking access to $outletName ($outletCode)…')),
      );

      final switched = await switchOutletWithVerification(context, outletId, outletName);
      if (!mounted) return;
      if (!switched) {
        setState(() => _isSwitching = false);
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Switched to $outletName ($outletCode) successfully!'),
          backgroundColor: Colors.green,
        ),
      );

      Navigator.pushAndRemoveUntil(
        context,
        MaterialPageRoute(
          builder: (_) => FutureBuilder<Widget>(
            future: HomeRouteHelper.resolve(),
            builder: (context, snapshot) =>
                snapshot.data ??
                const Scaffold(body: Center(child: CircularProgressIndicator())),
          ),
        ),
        (route) => false,
      );
    } catch (e) {
      if (!mounted) return;
      setState(() => _isSwitching = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Direct login failed: $e'),
          backgroundColor: Colors.red,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _bgLavender,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0.5,
        iconTheme: const IconThemeData(color: _purple),
        title: const Row(
          children: [
            Icon(Icons.grid_view_rounded, color: _purple, size: 22),
            SizedBox(width: 10),
            Text(
              'Overall Outlets',
              style: TextStyle(
                color: Color(0xFF3B0764),
                fontWeight: FontWeight.bold,
                fontSize: 18,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh_rounded, color: _purple),
            onPressed: _isLoading ? null : _loadData,
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: Stack(
        children: [
          _isLoading
              ? const Center(child: CircularProgressIndicator(color: _purple))
              : _errorMessage != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_errorMessage!, style: const TextStyle(color: Colors.red)),
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed: _loadData,
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadData,
                      child: SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Period Filter Pills
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  '${_outlets.length} Linked Outlet${_outlets.length == 1 ? '' : 's'} • Tap any outlet to login directly',
                                  style: TextStyle(
                                    color: Colors.grey.shade700,
                                    fontSize: 13,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                                _buildPeriodSelector(),
                              ],
                            ),
                            const SizedBox(height: 16),

                            // Top 3 Summary KPI Cards
                            _buildSummaryCards(),
                            const SizedBox(height: 20),

                            // Distribution & Sales Comparison Charts
                            _buildComparisonSection(),
                            const SizedBox(height: 20),

                            // Outlet Cards List (Tap to Direct Login)
                            ..._outlets.asMap().entries.map((entry) {
                              return _buildOutletCard(entry.value, entry.key);
                            }),
                          ],
                        ),
                      ),
                    ),
          if (_isSwitching)
            Container(
              color: Colors.black26,
              child: const Center(
                child: Card(
                  child: Padding(
                    padding: EdgeInsets.symmetric(horizontal: 24, vertical: 18),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        CircularProgressIndicator(color: _purple),
                        SizedBox(width: 16),
                        Text('Switching outlet...', style: TextStyle(fontWeight: FontWeight.w600)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildPeriodSelector() {
    const periods = [
      {'key': 'yesterday', 'label': 'Yesterday'},
      {'key': 'today', 'label': 'Today'},
      {'key': 'week', 'label': 'Week'},
      {'key': 'month', 'label': 'Month'},
    ];
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: const Color(0xFFE9D5FF)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: periods.map((p) {
          final isSelected = _selectedPeriod == p['key'];
          return InkWell(
            borderRadius: BorderRadius.circular(20),
            onTap: () {
              if (_selectedPeriod != p['key']) {
                setState(() => _selectedPeriod = p['key']!);
                _loadData();
              }
            },
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              decoration: BoxDecoration(
                color: isSelected ? _purple : Colors.transparent,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Text(
                p['label']!,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  color: isSelected ? Colors.white : const Color(0xFF4C1D95),
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildSummaryCards() {
    final pos = _num(_summary['pos_sale']);
    final online = _num(_summary['online_sale']);
    final total = _num(_summary['total_sale']);
    final clients = int.tryParse(_summary['client_count']?.toString() ?? '0') ?? 0;

    return LayoutBuilder(
      builder: (context, constraints) {
        final isNarrow = constraints.maxWidth < 720;
        final cards = [
          _summaryTile(
            label: 'Store / POS Sale',
            value: CurrencyService.format(pos),
            bg: const Color(0xFFEBF5FF),
            border: const Color(0xFFBFDBFE),
            valueColor: const Color(0xFF1D4ED8),
          ),
          _summaryTile(
            label: 'Online / App Sale',
            value: CurrencyService.format(online),
            bg: const Color(0xFFECFDF5),
            border: const Color(0xFFA7F3D0),
            valueColor: const Color(0xFF047857),
          ),
          _summaryTile(
            label: 'Total Sale ($clients Customers)',
            value: CurrencyService.format(total),
            bg: const Color(0xFFF5F3FF),
            border: const Color(0xFFDDD6FE),
            valueColor: _purple,
          ),
        ];

        if (isNarrow) {
          return Column(
            children: cards
                .map((c) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: c,
                    ))
                .toList(),
          );
        }
        return Row(
          children: [
            Expanded(child: cards[0]),
            const SizedBox(width: 14),
            Expanded(child: cards[1]),
            const SizedBox(width: 14),
            Expanded(child: cards[2]),
          ],
        );
      },
    );
  }

  Widget _summaryTile({
    required String label,
    required String value,
    required Color bg,
    required Color border,
    required Color valueColor,
  }) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: Colors.grey.shade700,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            value,
            style: TextStyle(
              fontSize: 21,
              fontWeight: FontWeight.bold,
              color: valueColor,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildComparisonSection() {
    final chartData = _outlets.asMap().entries.map((entry) {
      final idx = entry.key;
      final o = entry.value;
      return _OutletChartPoint(
        name: (o['outlet_name'] ?? 'Outlet').toString(),
        retail: _num(o['pos_sale']),
        fb: _num(o['online_sale']),
        total: _num(o['total_sale']),
        share: _num(o['share_percent']),
        color: _palette[idx % _palette.length],
      );
    }).toList();

    final hasNonZero = chartData.any((p) => p.total > 0);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFEDE9FE)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.bar_chart_rounded, color: _purple, size: 20),
              SizedBox(width: 8),
              Text(
                'Distribution & Sales Comparison',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.bold,
                  color: Color(0xFF4C1D95),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          LayoutBuilder(
            builder: (context, constraints) {
              final isNarrow = constraints.maxWidth < 800;
              final donut = SizedBox(
                height: 270,
                child: hasNonZero
                    ? SfCircularChart(
                        legend: const Legend(
                          isVisible: true,
                          position: LegendPosition.bottom,
                          overflowMode: LegendItemOverflowMode.wrap,
                        ),
                        series: <CircularSeries<_OutletChartPoint, String>>[
                          DoughnutSeries<_OutletChartPoint, String>(
                            dataSource: chartData,
                            xValueMapper: (d, _) => d.name,
                            yValueMapper: (d, _) => d.total,
                            pointColorMapper: (d, _) => d.color,
                            dataLabelMapper: (d, _) => '${d.share.toStringAsFixed(1)}%',
                            dataLabelSettings: const DataLabelSettings(
                              isVisible: true,
                              labelPosition: ChartDataLabelPosition.outside,
                            ),
                            innerRadius: '52%',
                          ),
                        ],
                      )
                    : Center(
                        child: Text(
                          'No sales recorded for this period',
                          style: TextStyle(color: Colors.grey.shade500),
                        ),
                      ),
              );

              final bar = SizedBox(
                height: 270,
                child: SfCartesianChart(
                  legend: const Legend(
                    isVisible: true,
                    position: LegendPosition.bottom,
                  ),
                  primaryXAxis: const CategoryAxis(
                    labelRotation: -25,
                    majorGridLines: MajorGridLines(width: 0),
                  ),
                  primaryYAxis: const NumericAxis(
                    minimum: 0,
                  ),
                  tooltipBehavior: TooltipBehavior(enable: true),
                  series: <CartesianSeries<_OutletChartPoint, String>>[
                    ColumnSeries<_OutletChartPoint, String>(
                      name: 'Store / POS',
                      dataSource: chartData,
                      xValueMapper: (d, _) => d.name,
                      yValueMapper: (d, _) => d.retail,
                      color: const Color(0xFF38BDF8),
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                    ),
                    ColumnSeries<_OutletChartPoint, String>(
                      name: 'Online / App',
                      dataSource: chartData,
                      xValueMapper: (d, _) => d.name,
                      yValueMapper: (d, _) => d.fb,
                      color: const Color(0xFF10B981),
                      borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                    ),
                  ],
                ),
              );

              if (isNarrow) {
                return Column(
                  children: [
                    donut,
                    const SizedBox(height: 16),
                    bar,
                  ],
                );
              }
              return Row(
                children: [
                  Expanded(flex: 5, child: donut),
                  const SizedBox(width: 16),
                  Expanded(flex: 6, child: bar),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildOutletCard(Map<String, dynamic> outlet, int index) {
    final name = (outlet['outlet_name'] ?? 'Outlet').toString();
    final code = (outlet['outlet_code'] ?? '').toString();
    final role = (outlet['role'] ?? 'CHILD').toString();
    final isCurrent = outlet['is_current'] == true;
    final pos = _num(outlet['pos_sale']);
    final online = _num(outlet['online_sale']);
    final total = _num(outlet['total_sale']);
    final bills = int.tryParse(outlet['bill_count']?.toString() ?? '0') ?? 0;
    final clients = int.tryParse(outlet['client_count']?.toString() ?? '0') ?? 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isCurrent ? _purple : const Color(0xFFE9D5FF),
          width: isCurrent ? 1.5 : 1,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: () => _directLoginToOutlet(outlet),
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Wrap(
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 4,
                      children: [
                        Text(
                          name,
                          style: const TextStyle(
                            fontSize: 15.5,
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF1E1B4B),
                          ),
                        ),
                        if (code.isNotEmpty)
                          Text(
                            '($code)',
                            style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                          ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                          decoration: BoxDecoration(
                            color: role == 'MASTER'
                                ? const Color(0xFFEDE9FE)
                                : const Color(0xFFE0F2FE),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            role,
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.bold,
                              color: role == 'MASTER'
                                  ? _purple
                                  : const Color(0xFF0369A1),
                            ),
                          ),
                        ),
                        if (isCurrent)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                            decoration: BoxDecoration(
                              color: const Color(0xFFDCFCE7),
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: const Text(
                              'CURRENT',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF15803D),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: isCurrent ? 'Current Outlet' : 'Direct Login to Outlet',
                    icon: Icon(
                      isCurrent ? Icons.check_circle_outline : Icons.open_in_new_rounded,
                      color: isCurrent ? Colors.green : _purple,
                      size: 20,
                    ),
                    onPressed: () => _directLoginToOutlet(outlet),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: _metricCol(
                      'Store / POS Sale',
                      CurrencyService.format(pos),
                      const Color(0xFF2563EB),
                    ),
                  ),
                  Expanded(
                    child: _metricCol(
                      'Online / App Sale',
                      CurrencyService.format(online),
                      const Color(0xFF059669),
                    ),
                  ),
                  Expanded(
                    child: _metricCol(
                      'Total ($bills bills • $clients customers)',
                      CurrencyService.format(total),
                      _purple,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _metricCol(String label, String value, Color color) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
        ),
        const SizedBox(height: 3),
        Text(
          value,
          style: TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.bold,
            color: color,
          ),
        ),
      ],
    );
  }
}

class _OutletChartPoint {
  final String name;
  final double retail;
  final double fb;
  final double total;
  final double share;
  final Color color;

  _OutletChartPoint({
    required this.name,
    required this.retail,
    required this.fb,
    required this.total,
    required this.share,
    required this.color,
  });
}
