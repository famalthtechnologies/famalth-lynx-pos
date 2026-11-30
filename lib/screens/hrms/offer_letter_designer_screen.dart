import 'dart:convert';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import '../../core/api/api_client.dart';
import '../../core/api/endpoints.dart';
import '../../core/printing/pos_invoice_printer.dart';

class OfferLetterPdfBuilder {
  static String sanitizePdfText(String input) {
    return input
        .replaceAll('—', '-')
        .replaceAll('–', '-')
        .replaceAll('•', '-')
        .replaceAll('’', "'")
        .replaceAll('‘', "'")
        .replaceAll('“', '"')
        .replaceAll('”', '"')
        .replaceAll('₹', 'INR ');
  }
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
      propertyInfo['pincode'] ?? propertyInfo['zip_code'],
    ].where((e) => e != null && e.toString().trim().isNotEmpty).join(', ');
    final companyPhone = (propertyInfo['mobile'] ?? propertyInfo['phone'] ?? '').toString();
    final companyEmail = (propertyInfo['email'] ?? '').toString();

    final trainingType = (template?['training_type'] ?? 'Paid').toString();
    final trainingDays = '${template?['training_duration_days'] ?? 30}';
    final probationMonths = '${template?['probation_months'] ?? 3}';
    final noticeDays = '${template?['notice_period_days'] ?? 30}';
    final monthlySalary = double.tryParse('${employee['base_salary'] ?? 0}') ?? 0.0;
    final annualCtc = (monthlySalary * 12).toStringAsFixed(0);

    final vars = <String, String>{
      '{{company_name}}': companyName,
      '{{company_address}}': companyAddress.isNotEmpty ? companyAddress : 'Head Office',
      '{{company_phone}}': companyPhone,
      '{{company_email}}': companyEmail,
      '{{employee_name}}': (employee['full_name'] ?? '[Employee Name]').toString(),
      '{{father_name}}': (employee['father_name'] ?? '-').toString(),
      '{{employee_code}}': (employee['employee_code'] ?? 'HR/OL/001').toString(),
      '{{department}}': (departmentName ?? employee['department'] ?? 'General').toString(),
      '{{designation}}': (designationName ?? 'Staff').toString(),
      '{{office_name}}': (officeName ?? 'Head Office').toString(),
      '{{shift_name}}': (shiftName ?? 'General Shift').toString(),
      '{{working_hours}}': (workingHours ?? '09:30 AM to 06:30 PM').toString(),
      '{{hire_date}}': (employee['hire_date'] ?? DateTime.now().toIso8601String().split('T')[0]).toString(),
      '{{base_salary}}': monthlySalary.toStringAsFixed(0),
      '{{annual_ctc}}': annualCtc,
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
    final pdf = await PosInvoicePrinter.createDocument();
    final primaryBlue = PdfColor.fromHex('#111827');
    final accentBlue = PdfColor.fromHex('#1F2937');
    final headerTint = PdfColor.fromHex('#F3F4F6');
    final lightBg = PdfColor.fromHex('#F9FAFB');
    final borderGrey = PdfColor.fromHex('#D1D5DB');
    final textDark = PdfColor.fromHex('#1F2937');
    final textMuted = PdfColor.fromHex('#6B7280');

    final companyName = (propertyInfo['property_name'] ?? propertyInfo['company_name'] ?? 'COMPANY NAME').toString();
    final companyAddress = [
      propertyInfo['address'] ?? propertyInfo['address_line1'],
      propertyInfo['city'],
      propertyInfo['state'],
      propertyInfo['pincode'] ?? propertyInfo['zip_code'],
    ].where((e) => e != null && e.toString().trim().isNotEmpty).join(', ');
    final companyEmail = (propertyInfo['email'] ?? '').toString().trim();
    final companyPhone = (propertyInfo['mobile'] ?? propertyInfo['phone'] ?? '').toString().trim();
    final companyWeb = (propertyInfo['website'] ?? '').toString().trim();
    final companyGstin = (propertyInfo['gstin'] ?? propertyInfo['pan_no'] ?? '').toString().trim();

    final empName = (employee['full_name'] ?? 'Candidate').toString();
    final empCode = (employee['employee_code'] ?? 'HR/OL/2026/001').toString();
    final empEmail = (employee['contact_email'] ?? '').toString().trim();
    final empPhone = (employee['mobile'] ?? '').toString().trim();
    final empCity = (propertyInfo['city'] ?? officeName ?? 'Head Office').toString();
    final joinDate = (employee['hire_date'] ?? DateTime.now().toIso8601String().split('T')[0]).toString();
    final desig = (designationName ?? 'Staff').toString();
    final dept = (departmentName ?? employee['department'] ?? 'General').toString();
    final monthlySalary = double.tryParse('${employee['base_salary'] ?? 0}') ?? 0.0;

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

    final List<Map<String, String>> bodyPages = [];
    if (customSingleBody != null && customSingleBody.trim().isNotEmpty) {
      bodyPages.add({
        'title': 'Offer of Employment',
        'body': resolvePlaceholders(
          customSingleBody,
          propertyInfo: propertyInfo,
          employee: employee,
          template: template,
          departmentName: dept,
          designationName: desig,
          officeName: officeName,
          shiftName: shiftName,
          workingHours: workingHours,
          salaryGroupName: salaryGroupName,
          leaveSummary: leaveSummary,
        ),
      });
    } else {
      for (int i = 1; i <= 4; i++) {
        final rawBody = (template['page${i}_body'] ?? '').toString();
        if (rawBody.trim().isEmpty) continue;
        bodyPages.add({
          'title': (template['page${i}_title'] ?? 'Section $i').toString(),
          'body': resolvePlaceholders(
            rawBody,
            propertyInfo: propertyInfo,
            employee: employee,
            template: template,
            departmentName: dept,
            designationName: desig,
            officeName: officeName,
            shiftName: shiftName,
            workingHours: workingHours,
            salaryGroupName: salaryGroupName,
            leaveSummary: leaveSummary,
          ),
        });
      }
    }
    if (bodyPages.isEmpty) {
      bodyPages.add({'title': 'Appointment & Compensation Summary', 'body': 'Offer of Employment'});
    }

    final showVerifiedStamp = template['show_verified_stamp'] != false;
    final hrName = sanitizePdfText((template['hr_signatory_name'] ?? 'HR Manager').toString());
    final hrTitle = sanitizePdfText((template['hr_signatory_title'] ?? 'Human Resources').toString());
    final compSigName = sanitizePdfText((template['company_signatory_name'] ?? 'Authorized Signatory').toString());
    final compSigTitle = sanitizePdfText(resolvePlaceholders(
      (template['company_signatory_title'] ?? '{{company_name}}').toString(),
      propertyInfo: propertyInfo,
      employee: employee,
      template: template,
    ));

    pw.Widget buildFooter(pw.Context ctx) {
      return pw.Column(
        children: [
          pw.Divider(color: borderGrey, thickness: 0.6),
          pw.SizedBox(height: 3),
          pw.Row(
            mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
            children: [
              pw.Text('${sanitizePdfText(companyName)} - Offer of Employment (Confidential)',
                  style: pw.TextStyle(fontSize: 8, color: textMuted)),
              pw.Text('Page ${ctx.pageNumber} of ${ctx.pagesCount}',
                  style: pw.TextStyle(fontSize: 8, color: textMuted)),
            ],
          ),
        ],
      );
    }

    // Combine all non-empty page bodies into flowing paragraphs so there is ZERO blank gap between pages!
    final combinedBody = bodyPages.map((p) {
      final t = (p['title'] ?? '').trim();
      final b = (p['body'] ?? '').trim();
      return t.isNotEmpty ? '$t\n$b' : b;
    }).join('\n\n');

    final lines = combinedBody.split('\n');
    final List<pw.Widget> flowWidgets = [];
    for (final rawLine in lines) {
      final line = sanitizePdfText(rawLine).trimRight();
      if (line.trim().isEmpty) {
        flowWidgets.add(pw.SizedBox(height: 4));
        continue;
      }
      final trimmed = line.trim().replaceFirst(RegExp(r'^[-*]\s+'), '');
      final isSectionHeading = RegExp(r'^\d+\.\s+[A-Za-z]').hasMatch(trimmed) && trimmed.length < 80;
      if (isSectionHeading) {
        flowWidgets.add(pw.SizedBox(height: 10));
        flowWidgets.add(pw.Container(
          width: double.infinity,
          padding: const pw.EdgeInsets.only(bottom: 3),
          decoration: pw.BoxDecoration(
            border: pw.Border(bottom: pw.BorderSide(color: borderGrey, width: 0.6)),
          ),
          child: pw.Text(trimmed,
              style: pw.TextStyle(fontSize: 12, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
        ));
        flowWidgets.add(pw.SizedBox(height: 5));
      } else {
        flowWidgets.add(pw.Padding(
          padding: const pw.EdgeInsets.only(bottom: 4),
          child: pw.Text(trimmed,
              style: pw.TextStyle(fontSize: 11, lineSpacing: 3.2, color: textDark)),
        ));
      }
    }

    // Annexure A: Compensation Structure + Candidate Acceptance + Signatures & Verified Stamp
    final basicM = monthlySalary * 0.50;
    final hraM = monthlySalary * 0.20;
    final convM = monthlySalary * 0.10;
    final specM = monthlySalary * 0.20;
    final totalM = monthlySalary;
    final totalA = totalM * 12;

    pw.TableRow salaryRow(String label, double mVal, {bool bold = false, bool shaded = false}) {
      final style = pw.TextStyle(
        fontSize: 9,
        fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
        color: textDark,
      );
      return pw.TableRow(
        decoration: pw.BoxDecoration(color: shaded ? lightBg : PdfColors.white),
        children: [
          pw.Padding(padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 5), child: pw.Text(label, style: style)),
          pw.Padding(
              padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 5),
              child: pw.Align(alignment: pw.Alignment.centerRight, child: pw.Text(mVal.toStringAsFixed(0), style: style))),
          pw.Padding(
              padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 5),
              child: pw.Align(
                  alignment: pw.Alignment.centerRight, child: pw.Text((mVal * 12).toStringAsFixed(0), style: style))),
        ],
      );
    }

    // Single MultiPage so Offer Letter + Annexure A + Acceptance + Signatures flow cleanly with NO huge blank gaps
    pdf.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.fromLTRB(36, 30, 36, 26),
        footer: buildFooter,
        build: (pw.Context ctx) {
          return [
            // Clean Classic Letterhead (matches FAMALTH TECHNOLOGIES sample)
            pw.Text(sanitizePdfText(companyName.toUpperCase()),
                style: pw.TextStyle(fontSize: 20, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
            if (companyAddress.isNotEmpty)
              pw.Padding(
                padding: const pw.EdgeInsets.only(top: 2),
                child: pw.Text(sanitizePdfText(companyAddress),
                    style: pw.TextStyle(fontSize: 9.5, color: textMuted)),
              ),
            pw.SizedBox(height: 6),
            pw.Row(
              mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
              children: [
                pw.Text(
                  sanitizePdfText([
                    if (companyEmail.isNotEmpty) 'Email: $companyEmail',
                    if (companyPhone.isNotEmpty) 'Phone: $companyPhone',
                  ].join('  |  ')),
                  style: pw.TextStyle(fontSize: 9, color: textMuted),
                ),
                pw.Text('Date: $joinDate   |   Ref: $empCode',
                    style: pw.TextStyle(fontSize: 9.5, fontWeight: pw.FontWeight.bold, color: textDark)),
              ],
            ),
            pw.SizedBox(height: 4),
            pw.Divider(color: primaryBlue, thickness: 1.0),
            pw.SizedBox(height: 10),
            pw.Text('To', style: pw.TextStyle(fontSize: 10.5, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
            pw.Text(sanitizePdfText(empName), style: pw.TextStyle(fontSize: 11, fontWeight: pw.FontWeight.bold, color: textDark)),
            pw.Text(sanitizePdfText('$desig / $dept'), style: pw.TextStyle(fontSize: 10.5, color: textDark)),
            pw.Text('Employee ID: $empCode', style: pw.TextStyle(fontSize: 10, color: textDark)),
            if (empEmail.isNotEmpty || empPhone.isNotEmpty)
              pw.Text(
                sanitizePdfText([
                  if (empEmail.isNotEmpty) 'Email: $empEmail',
                  if (empPhone.isNotEmpty) 'Phone: $empPhone',
                ].join('  |  ')),
                style: pw.TextStyle(fontSize: 9.5, color: textDark),
              ),
            pw.SizedBox(height: 12),
            pw.Text(
              sanitizePdfText('Subject: Offer of Employment for the Position of $desig ($dept)'),
              style: pw.TextStyle(fontSize: 11.5, fontWeight: pw.FontWeight.bold, color: primaryBlue),
            ),
            pw.SizedBox(height: 10),
            ...flowWidgets,
            pw.SizedBox(height: 14),
            // Annexure A: Compensation Structure (kept cleanly together)
            pw.Text('Annexure A: Compensation Structure',
                style: pw.TextStyle(fontSize: 11.5, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
            pw.SizedBox(height: 3),
            pw.Text(
              sanitizePdfText('Candidate: $empName  |  Designation: $desig  |  Pay Group: ${salaryGroupName ?? 'Standard'}'),
              style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: textDark),
            ),
            pw.SizedBox(height: 6),
            pw.Table(
              border: pw.TableBorder.all(color: borderGrey, width: 0.6),
              columnWidths: {
                0: const pw.FlexColumnWidth(3),
                1: const pw.FlexColumnWidth(1.3),
                2: const pw.FlexColumnWidth(1.3),
              },
              children: [
                pw.TableRow(
                  decoration: pw.BoxDecoration(color: headerTint),
                  children: [
                    pw.Padding(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                      child: pw.Text('Salary Component',
                          style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
                    ),
                    pw.Padding(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                      child: pw.Align(
                        alignment: pw.Alignment.centerRight,
                        child: pw.Text('Monthly',
                            style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
                      ),
                    ),
                    pw.Padding(
                      padding: const pw.EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                      child: pw.Align(
                        alignment: pw.Alignment.centerRight,
                        child: pw.Text('Annual',
                            style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
                      ),
                    ),
                  ],
                ),
                salaryRow('Basic Salary (50%)', basicM),
                salaryRow('House Rent Allowance (HRA - 20%)', hraM, shaded: true),
                salaryRow('Conveyance / Transport Allowance (10%)', convM),
                salaryRow('Special / Other Allowances (20%)', specM, shaded: true),
                salaryRow('Gross Monthly / Annual Salary (A)', totalM, bold: true, shaded: true),
                salaryRow('Total Cost to Company (CTC = ${totalA.toStringAsFixed(0)} / yr)', totalM, bold: true, shaded: true),
              ],
            ),
            pw.SizedBox(height: 5),
            pw.Text(
              'Note: Statutory deductions (PF, ESIC, PT, TDS) apply as per prevailing laws and company policy.',
              style: pw.TextStyle(fontSize: 8, fontStyle: pw.FontStyle.italic, color: textMuted),
            ),
            pw.SizedBox(height: 12),
            // Candidate Acceptance + Signatures + Stamp kept together via pw.Wrap
            pw.Wrap(
              children: [
                pw.Container(
                  width: double.infinity,
                  padding: const pw.EdgeInsets.all(10),
                  decoration: pw.BoxDecoration(
                    color: lightBg,
                    border: pw.Border.all(color: borderGrey, width: 0.7),
                    borderRadius: const pw.BorderRadius.all(pw.Radius.circular(4)),
                  ),
                  child: pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text('Candidate Acceptance Declaration',
                          style: pw.TextStyle(fontSize: 10, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
                      pw.SizedBox(height: 4),
                      pw.Text(
                        sanitizePdfText(
                            'I, $empName, have read, understood, and accept the terms and conditions stated in this offer letter and Annexure A. I confirm that I will join duty on $joinDate.'),
                        style: pw.TextStyle(fontSize: 9, lineSpacing: 2.2, color: textDark),
                      ),
                      pw.SizedBox(height: 14),
                      pw.Row(
                        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                        children: [
                          pw.Text('Signature: ____________________________',
                              style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: textDark)),
                          pw.Text('Date: $joinDate   Place: ${sanitizePdfText(empCity)}',
                              style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: primaryBlue)),
                        ],
                      ),
                    ],
                  ),
                ),
                pw.SizedBox(height: 18, width: double.infinity),
                pw.Row(
                  mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: pw.CrossAxisAlignment.end,
                  children: [
                    pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        if (hrSigBytes != null)
                          pw.Image(pw.MemoryImage(hrSigBytes), height: 38, fit: pw.BoxFit.contain)
                        else
                          pw.SizedBox(height: 28),
                        pw.Container(width: 145, height: 0.8, color: primaryBlue),
                        pw.SizedBox(height: 3),
                        pw.Text(hrName, style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: textDark)),
                        pw.Text(hrTitle, style: pw.TextStyle(fontSize: 8, color: textMuted)),
                      ],
                    ),
                    if (showVerifiedStamp && stampBytes != null)
                      pw.Image(pw.MemoryImage(stampBytes), height: 54, fit: pw.BoxFit.contain),
                    pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.end,
                      children: [
                        pw.SizedBox(height: 28),
                        pw.Container(width: 145, height: 0.8, color: primaryBlue),
                        pw.SizedBox(height: 3),
                        pw.Text(compSigName, style: pw.TextStyle(fontSize: 9, fontWeight: pw.FontWeight.bold, color: textDark)),
                        pw.Text(compSigTitle, style: pw.TextStyle(fontSize: 8, color: textMuted)),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ];
        },
      ),
    );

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
    '{{annual_ctc}}',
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
      'template_name': 'Standard Full-Time Offer (Corporate)',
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
          'Annual increment of 8% - 15% based on KPI achievement, attendance discipline, and management performance review after completion of 12 months.',
      'global_company_policy':
          'All employees must strictly follow workplace ethics, punctuality, biometric/GPS attendance rules, dress code, zero-tolerance data privacy, and POS/cash integrity.',
      'hr_signatory_name': 'HR Manager',
      'hr_signatory_title': 'Human Resources Department',
      'company_signatory_name': 'Director / Authorized Signatory',
      'company_signatory_title': '{{company_name}}',
      'show_verified_stamp': true,
      'page1_title': 'Appointment, Location & Compensation',
      'page1_body':
          'Dear {{employee_name}},\n\nFollowing our recent discussions and interviews, we are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}. Your employment will be governed by the terms and conditions outlined below.\n\n1. COMMENCEMENT & WORK LOCATION\nYour employment will commence on {{hire_date}} (or earlier as mutually agreed). You will initially be based at {{office_name}} ({{company_address}}), and the company reserves the right to transfer you to any other branch, subsidiary, or client location as required. Your standard working schedule will be {{working_hours}} under {{shift_name}}, subject to operational requirements. Your academic qualification ({{qualification}}) and background ({{experience_type}}, {{total_experience}}) have been recorded in our HR master.\n\n2. COMPENSATION & BENEFITS\nYour compensation will be governed by Salary Group {{salary_group}} with a monthly base salary of INR {{base_salary}}/- and an annual Cost to Company (CTC) of INR {{annual_ctc}}/-. The detailed monthly and annual salary breakup is provided in Annexure A. {{increment_rule}}\n\n3. PROBATION & CONFIRMATION\nYou will be on a probation period of {{probation_months}} months from your date of joining ({{hire_date}}). Upon satisfactory performance review, your employment will be confirmed in writing.',
      'page2_title': 'Training, Leave Policy & Joining Formalities',
      'page2_body':
          '4. TRAINING & DEVELOPMENT\nYour onboarding includes {{training_policy}}. You are expected to complete all assigned operational, software, and compliance training modules diligently.\n\n5. LEAVE POLICY\nYour annual leave entitlement is structured as {{leaves}}, in accordance with prevailing HR policy. Any unapproved absences or leave taken beyond your available balance will be treated as Leave Without Pay (LWP).\n\n6. DOCUMENTS REQUIRED ON JOINING\nPlease bring self-attested copies along with originals for verification on your joining date: Government-issued Photo ID & Address Proof (Aadhaar Card and PAN Card), educational certificates and mark sheets, relieving letter and last 3 months salary slips from your previous employer (if applicable), four recent passport-size photographs, and bank account details for salary disbursement.',
      'page3_title': 'Notice Period, Resignation & Company Policies',
      'page3_body':
          '7. NOTICE PERIOD & TERMINATION\nEither party may terminate this employment contract by providing {{notice_period}} prior written notice. {{notice_salary_policy}} The company reserves the right to terminate employment immediately without notice in cases of misconduct, breach of trust, or violation of company policies.\n\n8. BEFORE-RESIGNATION POLICY\n{{before_resign_policy}}\n\n9. CONFIDENTIALITY & GLOBAL COMPANY POLICY\nDuring your employment and thereafter, you shall maintain strict confidentiality regarding all proprietary information, customer data, pricing, software credentials, and financial records of {{company_name}}. {{global_company_policy}}',
      'page4_title': 'Offer Validity & Acceptance',
      'page4_body':
          '10. OFFER ACCEPTANCE\nPlease sign and return a copy of this letter as a token of your acceptance. A formal Appointment Letter will be issued upon your joining on {{hire_date}}. We welcome you to {{company_name}} and look forward to a mutually rewarding association.\n\nYours sincerely,\nFor {{company_name}}',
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
        ? '${shiftObj['start_time'] ?? '09:30'} to ${shiftObj['end_time'] ?? '18:30'}'
        : '09:30 AM to 06:30 PM';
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
    showDialog(
      context: context,
      builder: (dCtx) => Dialog(
        child: SizedBox(
          width: 820,
          height: 680,
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                color: const Color(0xFF1E3A8A),
                child: Row(
                  children: [
                    const Icon(Icons.description_outlined, color: Colors.white),
                    const SizedBox(width: 8),
                    const Expanded(
                      child: Text(
                        'Executive Offer Letter Preview (Multi-Page + Annexure A)',
                        style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
                      ),
                    ),
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669)),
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
              Expanded(child: _buildLiveDocumentPreviewPane()),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildLiveDocumentPreviewPane() {
    final emp = _selectedPreviewEmployee();
    final meta = _previewMeta(emp);
    final tpl = _collectPayload();
    final companyName = (_propertyInfo['property_name'] ?? _propertyInfo['company_name'] ?? 'COMPANY NAME').toString();
    final companyAddr = [
      _propertyInfo['address'] ?? _propertyInfo['address_line1'],
      _propertyInfo['city'],
      _propertyInfo['state'],
    ].where((e) => e != null && e.toString().trim().isNotEmpty).join(', ');
    final monthly = double.tryParse('${emp['base_salary'] ?? 0}') ?? 0.0;

    return Container(
      color: const Color(0xFFE2E8F0),
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          for (int n = 1; n <= 4; n++)
            if ((tpl['page${n}_body'] ?? '').toString().trim().isNotEmpty)
              Container(
                margin: const EdgeInsets.only(bottom: 16),
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(4),
                  boxShadow: const [BoxShadow(color: Colors.black12, blurRadius: 8, offset: Offset(0, 2))],
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (n == 1) ...[
                      Text(companyName.toUpperCase(),
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold, color: Color(0xFF1E3A8A))),
                      if (companyAddr.isNotEmpty)
                        Text(companyAddr, style: const TextStyle(fontSize: 11, color: Color(0xFF1E3A8A))),
                      const Divider(thickness: 2, color: Color(0xFF0F2942)),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Ref No: ${emp['employee_code'] ?? 'EMP-001'}',
                              style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600)),
                          Text('Date: ${emp['hire_date'] ?? ''}',
                              style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600)),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        decoration: const BoxDecoration(
                          color: Color(0xFFF8FAFC),
                          border: Border(left: BorderSide(color: Color(0xFF0F2942), width: 3.5)),
                        ),
                        child: Text(
                          'Subject: Offer of Employment for the Position of ${meta.desig} (${meta.dept})',
                          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.bold, color: Color(0xFF1E3A8A)),
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    Text(
                      (tpl['page${n}_title'] ?? 'Page $n').toString(),
                      style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF0F2942)),
                    ),
                    const Divider(color: Color(0xFFE2E8F0)),
                    Text(
                      OfferLetterPdfBuilder.resolvePlaceholders(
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
                      ),
                      style: const TextStyle(fontSize: 12, height: 1.55, color: Color(0xFF1E293B)),
                    ),
                    const SizedBox(height: 14),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Offer of Employment — Confidential',
                            style: TextStyle(fontSize: 10, color: Color(0xFF64748B))),
                        Text('Page $n of 5', style: const TextStyle(fontSize: 10, color: Color(0xFF64748B))),
                      ],
                    ),
                  ],
                ),
              ),
          // Annexure A Card
          Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(4),
              boxShadow: const [BoxShadow(color: Colors.black12, blurRadius: 8, offset: Offset(0, 2))],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Annexure A: Compensation Structure',
                    style: TextStyle(fontSize: 15, fontWeight: FontWeight.bold, color: Color(0xFF0F2942))),
                const SizedBox(height: 6),
                Text('Candidate: ${emp['full_name']} | Designation: ${meta.desig} | Group: ${meta.salaryGrp}',
                    style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: Color(0xFF1E3A8A))),
                const SizedBox(height: 10),
                Container(
                  color: const Color(0xFF0F2942),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  child: const Row(
                    children: [
                      Expanded(flex: 3, child: Text('Salary Component', style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold))),
                      Expanded(child: Text('Monthly', textAlign: TextAlign.right, style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold))),
                      Expanded(child: Text('Annual', textAlign: TextAlign.right, style: TextStyle(color: Colors.white, fontSize: 11, fontWeight: FontWeight.bold))),
                    ],
                  ),
                ),
                _previewSalaryLine('Basic Salary (50%)', monthly * 0.5),
                _previewSalaryLine('HRA (20%)', monthly * 0.2, shaded: true),
                _previewSalaryLine('Conveyance Allowance (10%)', monthly * 0.1),
                _previewSalaryLine('Special Allowance (20%)', monthly * 0.2, shaded: true),
                _previewSalaryLine('Total Cost to Company (CTC)', monthly, bold: true, shaded: true),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _previewSalaryLine(String label, double mVal, {bool bold = false, bool shaded = false}) {
    final style = TextStyle(fontSize: 11, fontWeight: bold ? FontWeight.bold : FontWeight.normal);
    return Container(
      color: shaded ? const Color(0xFFF8FAFC) : Colors.white,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      child: Row(
        children: [
          Expanded(flex: 3, child: Text(label, style: style)),
          Expanded(child: Text(mVal.toStringAsFixed(0), textAlign: TextAlign.right, style: style)),
          Expanded(child: Text((mVal * 12).toStringAsFixed(0), textAlign: TextAlign.right, style: style)),
        ],
      ),
    );
  }

  void _insertPlaceholder(TextEditingController targetCtrl, String token) {
    final sel = targetCtrl.selection;
    final txt = targetCtrl.text;
    final pos = sel.isValid ? sel.start : txt.length;
    targetCtrl.text = txt.substring(0, pos) + token + txt.substring(pos);
    targetCtrl.selection = TextSelection.collapsed(offset: pos + token.length);
    setState(() {});
  }

  Widget _hrmsCard({required String title, required IconData icon, required Widget child}) {
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE5E7EB)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: const Color(0xFFE03E2D)),
              const SizedBox(width: 8),
              Text(title,
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.bold, color: Color(0xFF1A1A2E))),
            ],
          ),
          const Divider(height: 20, color: Color(0xFFF1F5F9)),
          child,
        ],
      ),
    );
  }

  Widget _buildPageEditor(TextEditingController titleCtrl, TextEditingController bodyCtrl, String pageLabel) {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        _hrmsCard(
          title: '$pageLabel Section Heading',
          icon: Icons.title_rounded,
          child: TextField(
            controller: titleCtrl,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              labelText: '$pageLabel Heading',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
              isDense: true,
            ),
          ),
        ),
        _hrmsCard(
          title: 'Smart Auto-Fill Fields (Tap to Insert)',
          icon: Icons.auto_awesome_outlined,
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            children: _placeholders
                .map((p) => ActionChip(
                      label: Text(p, style: const TextStyle(fontSize: 10.5, color: Color(0xFF1E3A8A))),
                      backgroundColor: const Color(0xFFEFF6FF),
                      side: const BorderSide(color: Color(0xFFBFDBFE)),
                      padding: EdgeInsets.zero,
                      visualDensity: VisualDensity.compact,
                      onPressed: () => _insertPlaceholder(bodyCtrl, p),
                    ))
                .toList(),
          ),
        ),
        _hrmsCard(
          title: '$pageLabel Letter Content',
          icon: Icons.article_outlined,
          child: TextField(
            controller: bodyCtrl,
            maxLines: 14,
            onChanged: (_) => setState(() {}),
            decoration: InputDecoration(
              hintText: 'Write or edit $pageLabel content...',
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildPoliciesAndSignaturesTab() {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        _hrmsCard(
          title: 'Training, Probation & Notice Period Rules',
          icon: Icons.policy_outlined,
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _trainingType,
                      decoration: InputDecoration(
                          labelText: 'Training Type',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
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
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                          labelText: 'Training Days',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _probationMonthsCtrl,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                          labelText: 'Probation (Months)',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: _noticeDaysCtrl,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                          labelText: 'Notice Period (Days)',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _noticeSalaryCtrl,
                maxLines: 2,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: 'Notice Salary Pay / Recovery Condition',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _beforeResignCtrl,
                maxLines: 2,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: 'Before-Resignation Policy',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _incrementRuleCtrl,
                maxLines: 2,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: 'Salary Increment Rule',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _globalPolicyCtrl,
                maxLines: 3,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: 'Global Company Policy',
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                ),
              ),
            ],
          ),
        ),
        _hrmsCard(
          title: 'HR Digital Signature & Verified Company Stamp',
          icon: Icons.verified_user_outlined,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _hrNameCtrl,
                      decoration: InputDecoration(
                          labelText: 'HR Signatory Name',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: _hrTitleCtrl,
                      decoration: InputDecoration(
                          labelText: 'HR Signatory Title',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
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
                      decoration: InputDecoration(
                          labelText: 'Company Signatory Name',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: _compTitleCtrl,
                      decoration: InputDecoration(
                          labelText: 'Company Signatory Title',
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                          isDense: true),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Show Verified Company Stamp on Final Page', style: TextStyle(fontSize: 13)),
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
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.of(context).size.width >= 1050;
    return Scaffold(
      backgroundColor: const Color(0xFFF7F7F7),
      appBar: AppBar(
        title: const Text(
          'Offer Letter Designer',
          style: TextStyle(color: Color(0xFF1A1A2E), fontWeight: FontWeight.bold, fontSize: 18),
        ),
        backgroundColor: Colors.white,
        foregroundColor: const Color(0xFF1A1A2E),
        iconTheme: const IconThemeData(color: Color(0xFF1A1A2E)),
        elevation: 0,
        actions: [
          if (!isWide)
            TextButton.icon(
              onPressed: _loading ? null : _openLivePreviewDialog,
              icon: const Icon(Icons.visibility_outlined, color: Color(0xFF1E3A8A), size: 18),
              label: const Text('Preview', style: TextStyle(color: Color(0xFF1E3A8A), fontWeight: FontWeight.w600)),
            ),
          OutlinedButton.icon(
            onPressed: _loading ? null : _openPrintPreview,
            icon: const Icon(Icons.print_outlined, size: 17, color: Color(0xFF1A1A2E)),
            label: const Text('Print PDF', style: TextStyle(color: Color(0xFF1A1A2E), fontWeight: FontWeight.w600)),
            style: OutlinedButton.styleFrom(side: const BorderSide(color: Color(0xFFE5E7EB))),
          ),
          const SizedBox(width: 8),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
            ),
            onPressed: _loading || _saving ? null : () => _saveTemplate(),
            icon: const Icon(Icons.save_outlined, size: 17),
            label: Text(_saving ? 'Saving...' : 'Save Template'),
          ),
          const SizedBox(width: 12),
        ],
        bottom: TabBar(
          controller: _tabCtrl,
          isScrollable: true,
          labelColor: const Color(0xFFE03E2D),
          unselectedLabelColor: const Color(0xFF6B7280),
          indicatorColor: const Color(0xFFE03E2D),
          indicatorWeight: 2.5,
          tabs: const [
            Tab(text: 'Page 1: Appointment & Pay'),
            Tab(text: 'Page 2: Training & Leaves'),
            Tab(text: 'Page 3: Notice & Policies'),
            Tab(text: 'Page 4: Validity & Acceptance'),
            Tab(text: 'Policies & Signatures'),
          ],
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: Color(0xFFE03E2D)))
          : Column(
              children: [
                // Clean HRMS Template Toolbar
                Container(
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    border: Border(
                      top: BorderSide(color: Color(0xFFF1F5F9)),
                      bottom: BorderSide(color: Color(0xFFE5E7EB)),
                    ),
                  ),
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      SizedBox(
                        width: 290,
                        child: DropdownButtonFormField<int>(
                          initialValue: _selectedTemplateId,
                          isExpanded: true,
                          decoration: InputDecoration(
                            labelText: 'Offer Letter Format',
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                            isDense: true,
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
                        width: 240,
                        child: TextField(
                          controller: _tplNameCtrl,
                          decoration: InputDecoration(
                            labelText: 'Template Name',
                            border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                            isDense: true,
                          ),
                        ),
                      ),
                      if (_employees.isNotEmpty)
                        SizedBox(
                          width: 240,
                          child: DropdownButtonFormField<int>(
                            initialValue: _previewEmployeeId,
                            isExpanded: true,
                            decoration: InputDecoration(
                              labelText: 'Preview Employee',
                              border: OutlineInputBorder(borderRadius: BorderRadius.circular(8)),
                              isDense: true,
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
                        label: const Text('Default'),
                        selected: _isDefault,
                        selectedColor: const Color(0xFFECFDF5),
                        checkmarkColor: const Color(0xFF059669),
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
                  child: isWide
                      ? Row(
                          children: [
                            Expanded(
                              flex: 5,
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
                            Container(width: 1, color: const Color(0xFFE5E7EB)),
                            Expanded(
                              flex: 5,
                              child: Column(
                                children: [
                                  Container(
                                    width: double.infinity,
                                    color: Colors.white,
                                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                                    child: const Row(
                                      children: [
                                        Icon(Icons.visibility_outlined, size: 16, color: Color(0xFF1E3A8A)),
                                        SizedBox(width: 6),
                                        Text('Live Corporate Letter Preview (with Annexure A)',
                                            style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.bold, color: Color(0xFF1E3A8A))),
                                      ],
                                    ),
                                  ),
                                  Expanded(child: _buildLiveDocumentPreviewPane()),
                                ],
                              ),
                            ),
                          ],
                        )
                      : TabBarView(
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
