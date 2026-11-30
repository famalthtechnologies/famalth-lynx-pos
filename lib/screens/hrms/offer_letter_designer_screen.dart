import 'dart:convert';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';

class OfferLetterPdfBuilder {
  static String resolvePlaceholders(
    String templateText, {
    required Map<String, dynamic> propertyInfo,
    required Map<String, dynamic> employee,
    Map<String, dynamic>? template,
    String? departmentName,
    String? designationName,
    String? officeName,
    String? shiftName,
    String? workingHours,
    String? salaryGroupName,
    String? leaveSummary,
  }) {
    final companyName = (propertyInfo['property_name'] ?? propertyInfo['company_name'] ?? 'Our Company').toString();
    final companyAddress = [
      propertyInfo['address'] ?? propertyInfo['address_line1'],
      propertyInfo['city'],
      propertyInfo['state'],
    ].where((e) => e != null && e.toString().trim().isNotEmpty).join(', ');
    final companyPhone = (propertyInfo['mobile'] ?? propertyInfo['phone'] ?? '').toString();
    final companyEmail = (propertyInfo['email'] ?? '').toString();

    final trainingType = (template?['training_type'] ?? 'Paid').toString();
    final trainingDays = '${template?['training_duration_days'] ?? 30}';
    final probationMonths = '${template?['probation_months'] ?? 3}';
    final noticeDays = '${template?['notice_period_days'] ?? 30}';

    final vars = <String, String>{
      '{{company_name}}': companyName,
      '{{company_address}}': companyAddress.isNotEmpty ? companyAddress : 'Head Office',
      '{{company_phone}}': companyPhone,
      '{{company_email}}': companyEmail,
      '{{employee_name}}': (employee['full_name'] ?? '[Employee Name]').toString(),
      '{{father_name}}': (employee['father_name'] ?? '-').toString(),
      '{{employee_code}}': (employee['employee_code'] ?? 'NEW').toString(),
      '{{department}}': (departmentName ?? employee['department'] ?? 'General').toString(),
      '{{designation}}': (designationName ?? 'Staff').toString(),
      '{{office_name}}': (officeName ?? 'Head Office').toString(),
      '{{shift_name}}': (shiftName ?? 'General Shift').toString(),
      '{{working_hours}}': (workingHours ?? '09:00 AM - 06:00 PM').toString(),
      '{{hire_date}}': (employee['hire_date'] ?? DateTime.now().toIso8601String().split('T')[0]).toString(),
      '{{base_salary}}': (employee['base_salary'] ?? '0').toString(),
      '{{salary_group}}': (salaryGroupName ?? 'Standard Pay Structure').toString(),
      '{{leaves}}': (leaveSummary ?? 'As per Company Leave Policy').toString(),
      '{{qualification}}': (employee['qualification'] ?? '-').toString(),
      '{{experience_type}}': (employee['experience_type'] ?? 'Fresher').toString(),
      '{{total_experience}}': '${employee['total_experience_years'] ?? 0} Years',
      '{{training_policy}}': '$trainingType Training ($trainingDays days)',
      '{{probation_months}}': probationMonths,
      '{{notice_period}}': '$noticeDays days',
      '{{notice_salary_policy}}': (template?['notice_salary_policy'] ??
              'Full salary is paid for notice days duly served; unserved notice days are deductible from final settlement.')
          .toString(),
      '{{before_resign_policy}}': (template?['before_resign_policy'] ??
              'Employee must submit formal written resignation and complete full handover before relieving.')
          .toString(),
      '{{increment_rule}}': (template?['increment_rule'] ??
              'Annual increment reviewed every 12 months based on KPI and performance appraisal.')
          .toString(),
      '{{global_company_policy}}': (template?['global_company_policy'] ??
              'All employees must adhere to attendance discipline, code of conduct, and confidentiality rules.')
          .toString(),
    };

    var out = templateText;
    vars.forEach((k, v) {
      out = out.replaceAll(k, v);
    });
    return out;
  }

  static Future<void> printMultiPageOfferLetter({
    required Map<String, dynamic> template,
    required Map<String, dynamic> propertyInfo,
    required Map<String, dynamic> employee,
    String? departmentName,
    String? designationName,
    String? officeName,
    String? shiftName,
    String? workingHours,
    String? salaryGroupName,
    String? leaveSummary,
    String? customSingleBody,
  }) async {
    final pdf = pw.Document();
    final companyName = (propertyInfo['property_name'] ?? propertyInfo['company_name'] ?? 'Our Company').toString();
    final companyAddress = [
      propertyInfo['address'] ?? propertyInfo['address_line1'],
      propertyInfo['city'],
      propertyInfo['state'],
    ].where((e) => e != null && e.toString().trim().isNotEmpty).join(', ');

    Uint8List? hrSigBytes;
    final hrSigB64 = (template['hr_signature_base64'] ?? '').toString().trim();
    if (hrSigB64.isNotEmpty) {
      try {
        hrSigBytes = base64Decode(hrSigB64);
      } catch (_) {}
    }

    Uint8List? stampBytes;
    final stampB64 = (template['company_stamp_base64'] ?? '').toString().trim();
    if (stampB64.isNotEmpty) {
      try {
        stampBytes = base64Decode(stampB64);
      } catch (_) {}
    }

    final List<Map<String, String>> pages = [];
    if (customSingleBody != null && customSingleBody.trim().isNotEmpty) {
      final resolved = resolvePlaceholders(
        customSingleBody,
        propertyInfo: propertyInfo,
        employee: employee,
        template: template,
        departmentName: departmentName,
        designationName: designationName,
        officeName: officeName,
        shiftName: shiftName,
        workingHours: workingHours,
        salaryGroupName: salaryGroupName,
        leaveSummary: leaveSummary,
      );
      pages.add({'title': 'Offer of Employment', 'body': resolved});
    } else {
      for (int i = 1; i <= 4; i++) {
        final rawBody = (template['page${i}_body'] ?? '').toString();
        if (rawBody.trim().isEmpty) continue;
        final resolvedBody = resolvePlaceholders(
          rawBody,
          propertyInfo: propertyInfo,
          employee: employee,
          template: template,
          departmentName: departmentName,
          designationName: designationName,
          officeName: officeName,
          shiftName: shiftName,
          workingHours: workingHours,
          salaryGroupName: salaryGroupName,
          leaveSummary: leaveSummary,
        );
        pages.add({
          'title': (template['page${i}_title'] ?? 'Section $i').toString(),
          'body': resolvedBody,
        });
      }
    }

    if (pages.isEmpty) {
      pages.add({'title': 'Offer of Employment', 'body': 'Offer Letter'});
    }

    final totalPages = pages.length;
    final showVerifiedStamp = template['show_verified_stamp'] != false;
    final hrName = (template['hr_signatory_name'] ?? 'HR Manager').toString();
    final hrTitle = (template['hr_signatory_title'] ?? 'Human Resources').toString();
    final compSigName = (template['company_signatory_name'] ?? 'Authorized Signatory').toString();
    final compSigTitle = resolvePlaceholders(
      (template['company_signatory_title'] ?? '{{company_name}}').toString(),
      propertyInfo: propertyInfo,
      employee: employee,
      template: template,
    );

    for (int idx = 0; idx < totalPages; idx++) {
      final pageData = pages[idx];
      final isLastPage = idx == totalPages - 1;
      pdf.addPage(
        pw.Page(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(34),
          build: (pw.Context ctx) {
            return pw.Column(
              crossAxisAlignment: pw.CrossAxisAlignment.start,
              children: [
                // Company Header
                pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: pw.CrossAxisAlignment.start,
                  children: [
                    pw.Expanded(
                      child: pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          pw.Text(companyName.toUpperCase(),
                              style: pw.TextStyle(fontSize: 16, fontWeight: pw.FontWeight.bold, color: PdfColors.blue900)),
                          if (companyAddress.isNotEmpty)
                            pw.Text(companyAddress, style: const pw.TextStyle(fontSize: 8.5, color: PdfColors.grey700)),
                        ],
                      ),
                    ),
                    pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.end,
                      children: [
                        pw.Text('OFFER OF APPOINTMENT',
                            style: pw.TextStyle(fontSize: 10, fontWeight: pw.FontWeight.bold, color: PdfColors.blueGrey800)),
                        pw.Text('Ref: ${employee['employee_code'] ?? 'NEW'}',
                            style: const pw.TextStyle(fontSize: 8.5, color: PdfColors.grey700)),
                        pw.Text('Page ${idx + 1} of $totalPages',
                            style: pw.TextStyle(fontSize: 8.5, fontWeight: pw.FontWeight.bold, color: PdfColors.grey700)),
                      ],
                    ),
                  ],
                ),
                pw.SizedBox(height: 6),
                pw.Divider(thickness: 1.5, color: PdfColors.blue900),
                pw.SizedBox(height: 10),
                pw.Text(
                  pageData['title'] ?? '',
                  style: pw.TextStyle(fontSize: 13.5, fontWeight: pw.FontWeight.bold, color: PdfColors.black),
                ),
                pw.SizedBox(height: 10),
                pw.Expanded(
                  child: pw.Text(
                    pageData['body'] ?? '',
                    style: const pw.TextStyle(fontSize: 10.5, lineSpacing: 4.5, color: PdfColors.grey900),
                  ),
                ),
                if (isLastPage) ...[
                  pw.Divider(color: PdfColors.grey400),
                  pw.SizedBox(height: 10),
                  pw.Row(
                    mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: pw.CrossAxisAlignment.end,
                    children: [
                      // HR Digital Signature
                      pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.start,
                        children: [
                          if (hrSigBytes != null)
                            pw.Image(pw.MemoryImage(hrSigBytes), height: 42, fit: pw.BoxFit.contain)
                          else
                            pw.SizedBox(height: 36),
                          pw.Container(width: 150, height: 1, color: PdfColors.black),
                          pw.SizedBox(height: 3),
                          pw.Text(hrName, style: pw.TextStyle(fontSize: 9.5, fontWeight: pw.FontWeight.bold)),
                          pw.Text(hrTitle, style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey700)),
                        ],
                      ),
                      // Verified Stamp
                      if (showVerifiedStamp)
                        stampBytes != null
                            ? pw.Image(pw.MemoryImage(stampBytes), height: 64, fit: pw.BoxFit.contain)
                            : pw.Container(
                                padding: const pw.EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                                decoration: pw.BoxDecoration(
                                  border: pw.Border.all(color: PdfColors.green800, width: 1.8),
                                  borderRadius: const pw.BorderRadius.all(pw.Radius.circular(20)),
                                ),
                                child: pw.Column(
                                  children: [
                                    pw.Text('VERIFIED',
                                        style: pw.TextStyle(
                                            fontSize: 9.5, fontWeight: pw.FontWeight.bold, color: PdfColors.green800)),
                                    pw.Text(companyName.toUpperCase(),
                                        style: const pw.TextStyle(fontSize: 6.5, color: PdfColors.green800)),
                                  ],
                                ),
                              ),
                      // Company Signature
                      pw.Column(
                        crossAxisAlignment: pw.CrossAxisAlignment.end,
                        children: [
                          pw.SizedBox(height: 36),
                          pw.Container(width: 150, height: 1, color: PdfColors.black),
                          pw.SizedBox(height: 3),
                          pw.Text(compSigName, style: pw.TextStyle(fontSize: 9.5, fontWeight: pw.FontWeight.bold)),
                          pw.Text(compSigTitle, style: const pw.TextStyle(fontSize: 8, color: PdfColors.grey700)),
                        ],
                      ),
                    ],
                  ),
                ] else
                  pw.Align(
                    alignment: pw.Alignment.centerRight,
                    child: pw.Text('Continued on next page...',
                        style: pw.TextStyle(fontSize: 8, fontStyle: pw.FontStyle.italic, color: PdfColors.grey600)),
                  ),
              ],
            );
          },
        ),
      );
    }

    await Printing.layoutPdf(onLayout: (PdfPageFormat format) async => pdf.save());
  }
}

class OfferLetterDesignerScreen extends StatefulWidget {
  const OfferLetterDesignerScreen({super.key});

  @override
  State<OfferLetterDesignerScreen> createState() => _OfferLetterDesignerScreenState();
}

class _OfferLetterDesignerScreenState extends State<OfferLetterDesignerScreen> with SingleTickerProviderStateMixin {
  late TabController _tabCtrl;
  bool _loading = true;
  bool _saving = false;

  List<Map<String, dynamic>> _templates = [];
  int? _selectedTemplateId;

  Map<String, dynamic> _propertyInfo = {};
  List<Map<String, dynamic>> _employees = [];
  int? _previewEmployeeId;
  List<Map<String, dynamic>> _designations = [];
  List<Map<String, dynamic>> _shifts = [];
  List<Map<String, dynamic>> _offices = [];
  List<Map<String, dynamic>> _payStructures = [];
  List<Map<String, dynamic>> _leaveTypes = [];

  final _tplNameCtrl = TextEditingController();
  bool _isDefault = false;

  final _p1TitleCtrl = TextEditingController();
  final _p1BodyCtrl = TextEditingController();
  final _p2TitleCtrl = TextEditingController();
  final _p2BodyCtrl = TextEditingController();
  final _p3TitleCtrl = TextEditingController();
  final _p3BodyCtrl = TextEditingController();
  final _p4TitleCtrl = TextEditingController();
  final _p4BodyCtrl = TextEditingController();

  String _trainingType = 'Paid';
  final _trainingDaysCtrl = TextEditingController(text: '30');
  final _probationMonthsCtrl = TextEditingController(text: '3');
  final _noticeDaysCtrl = TextEditingController(text: '30');
  final _noticeSalaryCtrl = TextEditingController();
  final _beforeResignCtrl = TextEditingController();
  final _incrementRuleCtrl = TextEditingController();
  final _globalPolicyCtrl = TextEditingController();

  final _hrNameCtrl = TextEditingController();
  final _hrTitleCtrl = TextEditingController();
  String _hrSigB64 = '';
  final _compNameCtrl = TextEditingController();
  final _compTitleCtrl = TextEditingController();
  String _compStampB64 = '';
  bool _showVerifiedStamp = true;

  static const List<String> _placeholders = [
    '{{company_name}}',
    '{{company_address}}',
    '{{employee_name}}',
    '{{father_name}}',
    '{{employee_code}}',
    '{{department}}',
    '{{designation}}',
    '{{office_name}}',
    '{{shift_name}}',
    '{{working_hours}}',
    '{{hire_date}}',
    '{{salary_group}}',
    '{{base_salary}}',
    '{{leaves}}',
    '{{qualification}}',
    '{{experience_type}}',
    '{{total_experience}}',
    '{{training_policy}}',
    '{{probation_months}}',
    '{{notice_period}}',
    '{{notice_salary_policy}}',
    '{{before_resign_policy}}',
    '{{increment_rule}}',
    '{{global_company_policy}}',
  ];

  @override
  void initState() {
    super.initState();
    _tabCtrl = TabController(length: 5, vsync: this);
    _applyFallbackStandardTemplate();
    _loadAll();
  }

  void _applyFallbackStandardTemplate() {
    _applyTemplateToForm({
      'template_name': 'Standard Full-Time Offer (4 Pages)',
      'is_default': true,
      'training_type': 'Paid',
      'training_duration_days': 30,
      'probation_months': 3,
      'notice_period_days': 30,
      'notice_salary_policy':
          'Full salary is paid for notice days duly served with proper handover. Unserved notice period is deductible from final settlement.',
      'before_resign_policy':
          'Before resigning, the employee must submit written resignation to Reporting Manager & HR, complete client/stock/asset handover, and serve the full notice period.',
      'increment_rule':
          'Annual increment of 8%–15% based on KPI achievement, attendance discipline, and management performance review after completion of 12 months.',
      'global_company_policy':
          'All employees must strictly follow workplace ethics, punctuality, biometric/GPS attendance rules, dress code, zero-tolerance data privacy, and POS/cash integrity.',
      'hr_signatory_name': 'HR Manager',
      'hr_signatory_title': 'Human Resources Department',
      'company_signatory_name': 'Director / Authorized Signatory',
      'company_signatory_title': '{{company_name}}',
      'show_verified_stamp': true,
      'page1_title': 'Appointment & Compensation Summary',
      'page1_body':
          'Date: {{hire_date}}\nRef: {{employee_code}}\n\nDear {{employee_name}} (S/o / D/o {{father_name}}),\n\nWe are delighted to offer you employment at {{company_name}} ({{company_address}}).\n\n1. POSITION & WORK SCHEDULE\n- Department: {{department}}\n- Designation: {{designation}}\n- Assigned Office: {{office_name}}\n- Shift & Working Hours: {{shift_name}} ({{working_hours}})\n- Qualification: {{qualification}} | Experience: {{experience_type}} ({{total_experience}})\n\n2. COMPENSATION & PAY GROUP\n- Salary Group / Pay Structure: {{salary_group}}\n- Monthly Base Salary: {{base_salary}}\n- Salary Increment Rule: {{increment_rule}}',
      'page2_title': 'Training, Probation & Leave Entitlements',
      'page2_body':
          '3. TRAINING & PROBATION PERIOD\n- Training Policy: {{training_policy}}\n- Probation Period: {{probation_months}} Months from Date of Joining ({{hire_date}}).\n- During probation, performance, punctuality, and adherence to SOPs will be evaluated before confirmation.\n\n4. LEAVE ENTITLEMENTS\n- Annual Leave Allocation: {{leaves}}\n- Unapproved absences or excess leave beyond quota will be treated as Leave Without Pay (LWP).\n\n5. INCREMENT & APPRAISAL\n- {{increment_rule}}',
      'page3_title': 'Notice Period, Resignation & Company Policies',
      'page3_body':
          '6. NOTICE PERIOD & SALARY SETTLEMENT\n- Standard Notice Period: {{notice_period}}\n- Notice Salary Pay Rule: {{notice_salary_policy}}\n\n7. BEFORE-RESIGNATION POLICY\n- {{before_resign_policy}}\n\n8. GLOBAL COMPANY POLICY & CONFIDENTIALITY\n- {{global_company_policy}}\n- All business data, customer lists, pricing, and software credentials remain strictly confidential during and after employment.',
      'page4_title': 'Declaration, Verification & Signatures',
      'page4_body':
          '9. CANDIDATE ACCEPTANCE\nI, {{employee_name}}, confirm that I have read, understood, and accepted all terms, compensation details, training/probation conditions, notice period rules, and company policies mentioned across Pages 1 to 4 of this Offer Letter.\n\nI agree to report for duty on {{hire_date}} at {{office_name}}.\n\nCandidate Name: {{employee_name}}\nEmployee Code: {{employee_code}}\nDate: ___________________    Candidate Signature: ___________________',
    });
  }

  @override
  void dispose() {
    _tabCtrl.dispose();
    _tplNameCtrl.dispose();
    _p1TitleCtrl.dispose();
    _p1BodyCtrl.dispose();
    _p2TitleCtrl.dispose();
    _p2BodyCtrl.dispose();
    _p3TitleCtrl.dispose();
    _p3BodyCtrl.dispose();
    _p4TitleCtrl.dispose();
    _p4BodyCtrl.dispose();
    _trainingDaysCtrl.dispose();
    _probationMonthsCtrl.dispose();
    _noticeDaysCtrl.dispose();
    _noticeSalaryCtrl.dispose();
    _beforeResignCtrl.dispose();
    _incrementRuleCtrl.dispose();
    _globalPolicyCtrl.dispose();
    _hrNameCtrl.dispose();
    _hrTitleCtrl.dispose();
    _compNameCtrl.dispose();
    _compTitleCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadAll() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        ApiClient.get('/api/hrms/offer-letter-templates'),
        ApiClient.get(ApiEndpoints.propertyInfo).catchError((_) => {'data': {}}),
        ApiClient.get(ApiEndpoints.hrmsEmployees).catchError((_) => {'data': []}),
        ApiClient.get(ApiEndpoints.hrmsDesignations).catchError((_) => {'data': []}),
        ApiClient.get(ApiEndpoints.hrmsShifts).catchError((_) => {'data': []}),
        ApiClient.get(ApiEndpoints.hrmsOffices).catchError((_) => {'data': []}),
        ApiClient.get(ApiEndpoints.hrmsPayStructures).catchError((_) => {'data': []}),
        ApiClient.get(ApiEndpoints.hrmsLeaveTypes).catchError((_) => {'data': []}),
      ]);

      final tpls = List<Map<String, dynamic>>.from((results[0]['data'] as List?) ?? []);
      final propData = results[1]['data'] is Map ? Map<String, dynamic>.from(results[1]['data']) : <String, dynamic>{};
      final emps = List<Map<String, dynamic>>.from((results[2]['data'] as List?) ?? []);
      final desigs = List<Map<String, dynamic>>.from((results[3]['data'] as List?) ?? []);
      final shifts = List<Map<String, dynamic>>.from((results[4]['data'] as List?) ?? []);
      final offices = List<Map<String, dynamic>>.from((results[5]['data'] as List?) ?? []);
      final structs = List<Map<String, dynamic>>.from((results[6]['data'] as List?) ?? []);
      final leaves = List<Map<String, dynamic>>.from((results[7]['data'] as List?) ?? []);

      setState(() {
        _templates = tpls;
        _propertyInfo = propData;
        _employees = emps;
        _previewEmployeeId = emps.isNotEmpty ? emps.first['id'] as int? : null;
        _designations = desigs;
        _shifts = shifts;
        _offices = offices;
        _payStructures = structs;
        _leaveTypes = leaves;
        if (tpls.isNotEmpty) {
          _applyTemplateToForm(tpls.first);
        }
        _loading = false;
      });
    } catch (e) {
      setState(() => _loading = false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Failed to load designer data: $e')));
      }
    }
  }

  void _applyTemplateToForm(Map<String, dynamic> t) {
    _selectedTemplateId = t['id'] as int?;
    _tplNameCtrl.text = (t['template_name'] ?? 'Offer Letter').toString();
    _isDefault = t['is_default'] == true;
    _p1TitleCtrl.text = (t['page1_title'] ?? '').toString();
    _p1BodyCtrl.text = (t['page1_body'] ?? '').toString();
    _p2TitleCtrl.text = (t['page2_title'] ?? '').toString();
    _p2BodyCtrl.text = (t['page2_body'] ?? '').toString();
    _p3TitleCtrl.text = (t['page3_title'] ?? '').toString();
    _p3BodyCtrl.text = (t['page3_body'] ?? '').toString();
    _p4TitleCtrl.text = (t['page4_title'] ?? '').toString();
    _p4BodyCtrl.text = (t['page4_body'] ?? '').toString();
    final tt = (t['training_type'] ?? 'Paid').toString();
    _trainingType = ['Paid', 'Unpaid', 'Not Applicable'].contains(tt) ? tt : 'Paid';
    _trainingDaysCtrl.text = '${t['training_duration_days'] ?? 30}';
    _probationMonthsCtrl.text = '${t['probation_months'] ?? 3}';
    _noticeDaysCtrl.text = '${t['notice_period_days'] ?? 30}';
    _noticeSalaryCtrl.text = (t['notice_salary_policy'] ?? '').toString();
    _beforeResignCtrl.text = (t['before_resign_policy'] ?? '').toString();
    _incrementRuleCtrl.text = (t['increment_rule'] ?? '').toString();
    _globalPolicyCtrl.text = (t['global_company_policy'] ?? '').toString();
    _hrNameCtrl.text = (t['hr_signatory_name'] ?? 'HR Manager').toString();
    _hrTitleCtrl.text = (t['hr_signatory_title'] ?? 'Human Resources').toString();
    _hrSigB64 = (t['hr_signature_base64'] ?? '').toString();
    _compNameCtrl.text = (t['company_signatory_name'] ?? 'Authorized Signatory').toString();
    _compTitleCtrl.text = (t['company_signatory_title'] ?? '{{company_name}}').toString();
    _compStampB64 = (t['company_stamp_base64'] ?? '').toString();
    _showVerifiedStamp = t['show_verified_stamp'] != false;
  }

  Map<String, dynamic> _collectPayload() {
    return {
      'template_name': _tplNameCtrl.text.trim().isNotEmpty ? _tplNameCtrl.text.trim() : 'Custom Offer Letter',
      'is_default': _isDefault,
      'page1_title': _p1TitleCtrl.text.trim(),
      'page1_body': _p1BodyCtrl.text,
      'page2_title': _p2TitleCtrl.text.trim(),
      'page2_body': _p2BodyCtrl.text,
      'page3_title': _p3TitleCtrl.text.trim(),
      'page3_body': _p3BodyCtrl.text,
      'page4_title': _p4TitleCtrl.text.trim(),
      'page4_body': _p4BodyCtrl.text,
      'training_type': _trainingType,
      'training_duration_days': int.tryParse(_trainingDaysCtrl.text.trim()) ?? 30,
      'probation_months': int.tryParse(_probationMonthsCtrl.text.trim()) ?? 3,
      'notice_period_days': int.tryParse(_noticeDaysCtrl.text.trim()) ?? 30,
      'notice_salary_policy': _noticeSalaryCtrl.text.trim(),
      'before_resign_policy': _beforeResignCtrl.text.trim(),
      'increment_rule': _incrementRuleCtrl.text.trim(),
      'global_company_policy': _globalPolicyCtrl.text.trim(),
      'hr_signatory_name': _hrNameCtrl.text.trim(),
      'hr_signatory_title': _hrTitleCtrl.text.trim(),
      'hr_signature_base64': _hrSigB64,
      'company_signatory_name': _compNameCtrl.text.trim(),
      'company_signatory_title': _compTitleCtrl.text.trim(),
      'company_stamp_base64': _compStampB64,
      'show_verified_stamp': _showVerifiedStamp,
    };
  }

  Future<void> _saveTemplate({bool saveAsNew = false}) async {
    setState(() => _saving = true);
    try {
      final payload = _collectPayload();
      Map<String, dynamic> res;
      if (!saveAsNew && _selectedTemplateId != null) {
        res = await ApiClient.put('/api/hrms/offer-letter-templates/$_selectedTemplateId', payload);
      } else {
        if (saveAsNew) {
          payload['template_name'] = '${payload['template_name']} (Copy)';
          payload['is_default'] = false;
        }
        res = await ApiClient.post('/api/hrms/offer-letter-templates', payload);
      }
      final saved = Map<String, dynamic>.from(res['data'] ?? {});
      await _loadAll();
      if (saved['id'] != null) {
        final found = _templates.firstWhere((e) => e['id'] == saved['id'], orElse: () => saved);
        setState(() => _applyTemplateToForm(found));
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Offer Letter template saved!'), backgroundColor: Color(0xFF059669)),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Save error: $e')));
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _deleteCurrentTemplate() async {
    if (_selectedTemplateId == null || _templates.length <= 1) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('At least one offer letter template must remain.')),
      );
      return;
    }
    await ApiClient.delete('/api/hrms/offer-letter-templates/$_selectedTemplateId');
    await _loadAll();
  }

  Future<void> _pickImageBase64(bool isHrSig) async {
    final res = await FilePicker.pickFiles(type: FileType.image, withData: true);
    if (res != null && res.files.single.bytes != null) {
      final b64 = base64Encode(res.files.single.bytes!);
      setState(() {
        if (isHrSig) {
          _hrSigB64 = b64;
        } else {
          _compStampB64 = b64;
        }
      });
    }
  }

  Map<String, dynamic> _selectedPreviewEmployee() {
    if (_previewEmployeeId != null) {
      return _employees.firstWhere((e) => e['id'] == _previewEmployeeId, orElse: () => {});
    }
    return {
      'full_name': 'Ajay Kumar',
      'father_name': 'Rajesh Kumar',
      'employee_code': 'EMP-001',
      'department': 'Sales',
      'hire_date': DateTime.now().toIso8601String().split('T')[0],
      'base_salary': '25000',
      'qualification': 'MBA',
      'experience_type': 'Experienced',
      'total_experience_years': '2.5',
    };
  }

  String _lookup(List<Map<String, dynamic>> list, dynamic id, String key, String fallback) {
    final found = list.firstWhere((e) => e['id'] == id, orElse: () => {});
    final val = (found[key] ?? '').toString().trim();
    return val.isNotEmpty ? val : fallback;
  }

  ({String dept, String desig, String office, String shift, String hours, String salaryGrp, String leaves}) _previewMeta(
      Map<String, dynamic> emp) {
    final dept = (emp['department'] ?? 'General').toString();
    final desig = _lookup(_designations, emp['designation_id'], 'name', 'Staff');
    final office = _lookup(_offices, emp['office_id'], 'office_name', 'Head Office');
    final shiftObj = _shifts.firstWhere((s) => s['id'] == emp['shift_id'], orElse: () => {});
    final shift = (shiftObj['name'] ?? 'General Shift').toString();
    final hours = shiftObj.isNotEmpty
        ? '${shiftObj['start_time'] ?? '09:00'} to ${shiftObj['end_time'] ?? '18:00'}'
        : '09:00 AM to 06:00 PM';
    final salaryGrp = _lookup(_payStructures, emp['pay_structure_id'], 'name', 'Standard Pay Structure');
    final leaves = _leaveTypes.isNotEmpty
        ? _leaveTypes.map((lt) => '${lt['name']}: ${lt['annual_quota'] ?? 0} days/yr').join(' | ')
        : 'As per Company Leave Policy';
    return (dept: dept, desig: desig, office: office, shift: shift, hours: hours, salaryGrp: salaryGrp, leaves: leaves);
  }

  Future<void> _openPrintPreview() async {
    final emp = _selectedPreviewEmployee();
    final meta = _previewMeta(emp);
    await OfferLetterPdfBuilder.printMultiPageOfferLetter(
      template: _collectPayload(),
      propertyInfo: _propertyInfo,
      employee: emp,
      departmentName: meta.dept,
      designationName: meta.desig,
      officeName: meta.office,
      shiftName: meta.shift,
      workingHours: meta.hours,
      salaryGroupName: meta.salaryGrp,
      leaveSummary: meta.leaves,
    );
  }

  void _openLivePreviewDialog() {
    final emp = _selectedPreviewEmployee();
    final meta = _previewMeta(emp);
    final tpl = _collectPayload();
    showDialog(
      context: context,
      builder: (dCtx) => Dialog(
        child: SizedBox(
          width: 780,
          height: 620,
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                color: const Color(0xFF1E3A8A),
                child: Row(
                  children: [
                    const Icon(Icons.preview_outlined, color: Colors.white),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '4-Page Offer Letter Live Preview — ${emp['full_name'] ?? 'Sample'}',
                        style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                      ),
                    ),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
                      onPressed: _openPrintPreview,
                      icon: const Icon(Icons.print, size: 16),
                      label: const Text('Print / Save PDF'),
                    ),
                    const SizedBox(width: 8),
                    IconButton(
                      icon: const Icon(Icons.close, color: Colors.white),
                      onPressed: () => Navigator.pop(dCtx),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: ListView.builder(
                  padding: const EdgeInsets.all(18),
                  itemCount: 4,
                  itemBuilder: (_, idx) {
                    final n = idx + 1;
                    final title = (tpl['page${n}_title'] ?? 'Page $n').toString();
                    final body = OfferLetterPdfBuilder.resolvePlaceholders(
                      (tpl['page${n}_body'] ?? '').toString(),
                      propertyInfo: _propertyInfo,
                      employee: emp,
                      template: tpl,
                      departmentName: meta.dept,
                      designationName: meta.desig,
                      officeName: meta.office,
                      shiftName: meta.shift,
                      workingHours: meta.hours,
                      salaryGroupName: meta.salaryGrp,
                      leaveSummary: meta.leaves,
                    );
                    return Container(
                      margin: const EdgeInsets.only(bottom: 16),
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: const Color(0xFFCBD5E1)),
                        boxShadow: const [BoxShadow(color: Colors.black12, blurRadius: 4, offset: Offset(0, 2))],
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                (_propertyInfo['property_name'] ?? 'COMPANY').toString().toUpperCase(),
                                style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: Color(0xFF1E3A8A)),
                              ),
                              Text('Page $n of 4', style: const TextStyle(fontSize: 11, color: Colors.grey)),
                            ],
                          ),
                          const Divider(),
                          Text(title, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 8),
                          Text(body, style: const TextStyle(fontSize: 12.5, height: 1.5)),
                        ],
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _insertPlaceholder(TextEditingController targetCtrl, String token) {
    final sel = targetCtrl.selection;
    final txt = targetCtrl.text;
    final pos = sel.isValid ? sel.start : txt.length;
    targetCtrl.text = txt.substring(0, pos) + token + txt.substring(pos);
    targetCtrl.selection = TextSelection.collapsed(offset: pos + token.length);
  }

  Widget _buildPageEditor(TextEditingController titleCtrl, TextEditingController bodyCtrl, String pageLabel) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: titleCtrl,
          decoration: InputDecoration(
            labelText: '$pageLabel Heading',
            border: const OutlineInputBorder(),
            isDense: true,
          ),
        ),
        const SizedBox(height: 10),
        const Text('Tap a smart field below to auto-insert into this page:',
            style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: Color(0xFF475569))),
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: _placeholders
              .map((p) => ActionChip(
                    label: Text(p, style: const TextStyle(fontSize: 10.5)),
                    padding: EdgeInsets.zero,
                    visualDensity: VisualDensity.compact,
                    onPressed: () => _insertPlaceholder(bodyCtrl, p),
                  ))
              .toList(),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: bodyCtrl,
          maxLines: 16,
          decoration: InputDecoration(
            labelText: '$pageLabel Content',
            alignLabelWithHint: true,
            border: const OutlineInputBorder(),
          ),
        ),
      ],
    );
  }

  Widget _buildPoliciesAndSignaturesTab() {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('Training, Probation & Notice Period Rules',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF0F172A))),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                initialValue: _trainingType,
                decoration: const InputDecoration(labelText: 'Training Type', border: OutlineInputBorder(), isDense: true),
                items: ['Paid', 'Unpaid', 'Not Applicable']
                    .map((t) => DropdownMenuItem(value: t, child: Text(t)))
                    .toList(),
                onChanged: (v) => setState(() => _trainingType = v ?? 'Paid'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _trainingDaysCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Training Days', border: OutlineInputBorder(), isDense: true),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _probationMonthsCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Probation (Months)', border: OutlineInputBorder(), isDense: true),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _noticeDaysCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Notice Period (Days)', border: OutlineInputBorder(), isDense: true),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _noticeSalaryCtrl,
          maxLines: 2,
          decoration: const InputDecoration(
            labelText: 'Notice Period Salary Pay / Recovery Condition',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _beforeResignCtrl,
          maxLines: 2,
          decoration: const InputDecoration(
            labelText: 'Before-Resignation Policy',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _incrementRuleCtrl,
          maxLines: 2,
          decoration: const InputDecoration(
            labelText: 'Salary Increment Rule',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _globalPolicyCtrl,
          maxLines: 3,
          decoration: const InputDecoration(
            labelText: 'Global Company Policy',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 18),
        const Divider(),
        const Text('HR Digital Signature & Company Verified Stamp',
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF0F172A))),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _hrNameCtrl,
                decoration: const InputDecoration(labelText: 'HR Signatory Name', border: OutlineInputBorder(), isDense: true),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _hrTitleCtrl,
                decoration: const InputDecoration(labelText: 'HR Signatory Designation', border: OutlineInputBorder(), isDense: true),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            OutlinedButton.icon(
              onPressed: () => _pickImageBase64(true),
              icon: const Icon(Icons.draw_outlined, size: 18),
              label: const Text('Upload HR Digital Signature'),
            ),
            if (_hrSigB64.isNotEmpty) ...[
              const SizedBox(width: 10),
              Image.memory(base64Decode(_hrSigB64), height: 42),
              IconButton(
                icon: const Icon(Icons.clear, color: Colors.red, size: 18),
                onPressed: () => setState(() => _hrSigB64 = ''),
              ),
            ],
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _compNameCtrl,
                decoration: const InputDecoration(labelText: 'Company Signatory Name', border: OutlineInputBorder(), isDense: true),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _compTitleCtrl,
                decoration: const InputDecoration(labelText: 'Company Signatory Title', border: OutlineInputBorder(), isDense: true),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Show Verified Company Stamp on Page 4'),
          value: _showVerifiedStamp,
          onChanged: (v) => setState(() => _showVerifiedStamp = v),
        ),
        Row(
          children: [
            OutlinedButton.icon(
              onPressed: () => _pickImageBase64(false),
              icon: const Icon(Icons.verified_outlined, size: 18),
              label: const Text('Upload Custom Stamp Image (Optional)'),
            ),
            if (_compStampB64.isNotEmpty) ...[
              const SizedBox(width: 10),
              Image.memory(base64Decode(_compStampB64), height: 42),
              IconButton(
                icon: const Icon(Icons.clear, color: Colors.red, size: 18),
                onPressed: () => setState(() => _compStampB64 = ''),
              ),
            ],
          ],
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF8FAFC),
      appBar: AppBar(
        title: const Text(
          'Offer Letter Designer (4-Page Builder)',
          style: TextStyle(color: Color(0xFF1A1A2E), fontWeight: FontWeight.bold, fontSize: 17),
        ),
        backgroundColor: Colors.white,
        foregroundColor: const Color(0xFF1A1A2E),
        iconTheme: const IconThemeData(color: Color(0xFF1A1A2E)),
        elevation: 0.5,
        actions: [
          TextButton.icon(
            onPressed: _loading ? null : _openLivePreviewDialog,
            icon: const Icon(Icons.visibility_outlined, color: Color(0xFF1E3A8A), size: 18),
            label: const Text('Live Preview', style: TextStyle(color: Color(0xFF1E3A8A), fontWeight: FontWeight.w600)),
          ),
          TextButton.icon(
            onPressed: _loading ? null : _openPrintPreview,
            icon: const Icon(Icons.print_outlined, color: Color(0xFF1E3A8A), size: 18),
            label: const Text('Print PDF', style: TextStyle(color: Color(0xFF1E3A8A), fontWeight: FontWeight.w600)),
          ),
          const SizedBox(width: 6),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669), foregroundColor: Colors.white),
            onPressed: _loading || _saving ? null : () => _saveTemplate(),
            icon: const Icon(Icons.save_outlined, size: 18),
            label: Text(_saving ? 'Saving...' : 'Save Template'),
          ),
          const SizedBox(width: 10),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          labelColor: const Color(0xFFE03E2D),
          unselectedLabelColor: const Color(0xFF64748B),
          indicatorColor: const Color(0xFFE03E2D),
          tabs: const [
            Tab(text: 'Page 1: Appointment & Pay'),
            Tab(text: 'Page 2: Training & Leaves'),
            Tab(text: 'Page 3: Notice & Policies'),
            Tab(text: 'Page 4: Acceptance & Seal'),
            Tab(text: 'Policies & Signatures'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                // Top Template & Preview Bar
                Container(
                  color: const Color(0xFFF1F5F9),
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      SizedBox(
                        width: 240,
                        child: DropdownButtonFormField<int>(
                          initialValue: _selectedTemplateId,
                          decoration: const InputDecoration(
                            labelText: 'Select Format / Template',
                            border: OutlineInputBorder(),
                            isDense: true,
                            filled: true,
                            fillColor: Colors.white,
                          ),
                          items: _templates
                              .map((t) => DropdownMenuItem<int>(
                                    value: t['id'] as int?,
                                    child: Text('${t['template_name']}${t['is_default'] == true ? " (Default)" : ""}',
                                        overflow: TextOverflow.ellipsis),
                                  ))
                              .toList(),
                          onChanged: (v) {
                            final found = _templates.firstWhere((e) => e['id'] == v, orElse: () => {});
                            if (found.isNotEmpty) setState(() => _applyTemplateToForm(found));
                          },
                        ),
                      ),
                      SizedBox(
                        width: 220,
                        child: TextField(
                          controller: _tplNameCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Template Name',
                            border: OutlineInputBorder(),
                            isDense: true,
                            filled: true,
                            fillColor: Colors.white,
                          ),
                        ),
                      ),
                      if (_employees.isNotEmpty)
                        SizedBox(
                          width: 220,
                          child: DropdownButtonFormField<int>(
                            initialValue: _previewEmployeeId,
                            decoration: const InputDecoration(
                              labelText: 'Preview With Employee',
                              border: OutlineInputBorder(),
                              isDense: true,
                              filled: true,
                              fillColor: Colors.white,
                            ),
                            items: _employees
                                .map((e) => DropdownMenuItem<int>(
                                      value: e['id'] as int?,
                                      child: Text('${e['full_name']} (${e['employee_code']})', overflow: TextOverflow.ellipsis),
                                    ))
                                .toList(),
                            onChanged: (v) => setState(() => _previewEmployeeId = v),
                          ),
                        ),
                      FilterChip(
                        label: const Text('Default Format'),
                        selected: _isDefault,
                        onSelected: (v) => setState(() => _isDefault = v),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => _saveTemplate(saveAsNew: true),
                        icon: const Icon(Icons.copy_outlined, size: 16),
                        label: const Text('Save As New'),
                      ),
                      if (_templates.length > 1)
                        IconButton(
                          tooltip: 'Delete Template',
                          icon: const Icon(Icons.delete_outline, color: Colors.red),
                          onPressed: _deleteCurrentTemplate,
                        ),
                    ],
                  ),
                ),
                Expanded(
                  child: TabBarView(
                    controller: _tabCtrl,
                    children: [
                      _buildPageEditor(_p1TitleCtrl, _p1BodyCtrl, 'Page 1'),
                      _buildPageEditor(_p2TitleCtrl, _p2BodyCtrl, 'Page 2'),
                      _buildPageEditor(_p3TitleCtrl, _p3BodyCtrl, 'Page 3'),
                      _buildPageEditor(_p4TitleCtrl, _p4BodyCtrl, 'Page 4'),
                      _buildPoliciesAndSignaturesTab(),
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}
