# Famalth Lynx ERP & POS Suite - Master Documentation Wiki

Welcome to the **Famalth Lynx ERP & POS Suite Master Wiki**. This wiki serves as the central documentation portal for store owners, cashiers, kitchen staff, accountants, system administrators, and software engineers.

---

## Master Wiki Table of Contents

```mermaid
mindmap
  root((Famalth Lynx Wiki))
    Architecture & Tech
      System Architecture & Changelog
      Feature Coverage Matrix
      Master REST API Reference
      Backend & Frontend Guides
      Security & Rate Limiting
    Hospitality & Dining
      Captain Console & Floor Tables
      Contactless QR Ordering
      KDS & KOT Pipeline
      Restaurant & Hospitality Guide
    Retail, Stock & Procurement
      Enterprise POS Billing
      Stock Taking & Cycle Count
      Item Modifiers & Recipes
      Purchase Orders & Manual GRN
      Vendor & COA Sync
    Accounting & HRMS
      Chart of Accounts & Vouchers
      Bank Reconciliation & Loans
      HRMS Directory & Shifts
      Monthly Payroll & Payslips
    Cloud, AI & Automation
      1-Click Cloud Migration
      Lynx AI Assistant
      WhatsApp Queue & Automation
      Dynamic Console Routing
      A5 & Thermal Template Designer
```

---

## 1. Quick Start, Deployment & Infrastructure

| Document | Audience | Purpose | Link |
| :--- | :--- | :--- | :--- |
| **System Overview & Readme**| Everyone | Project introduction, stack overview, screenshots & quick setup | [README.md](../README.md) |
| **Retailer Installation Guide**| Store Owners | Automated Windows installation for backend & billing clients | [Retailer-Installation-Guide.md](./Retailer-Installation-Guide.md) |
| **Windows Installer Dev Guide**| Engineers | Building production Inno Setup exe installers | [Windows-Installer-Developer-Guide.md](./Windows-Installer-Developer-Guide.md) |
| **Web Deployment Guide**| SysAdmins | Compiling Flutter web and hosting on Node.js/Render | [Web-Deployment-Guide.md](./Web-Deployment-Guide.md) |
| **Render Cloud Deployment**| DevOps | Deploying PostgreSQL and backend services on Render.com | [Render-Cloud-Deployment-Guide.md](./Render-Cloud-Deployment-Guide.md) |
| **Own Server Deployment**| DevOps | Self-hosting on private VPS (Ubuntu/Debian/Windows Server) | [Own-Server-Online-Deployment-Guide.md](./Own-Server-Online-Deployment-Guide.md) |
| **Google Gmail OAuth2 Setup**| Admins | Setting up OAuth2 credentials for secure OTP/bill emailing | [Google-Gmail-OAuth2-Setup-Guide.md](./Google-Gmail-OAuth2-Setup-Guide.md) |
| **Settings & Config Guide**| Admins | Configuration options and multi-tenant parameters | [Settings-Guide.md](./Settings-Guide.md) |
| **Disaster Recovery & Restore**| Admins / Devs | AES-256 cloud backups, sync tracker & 1-click bare-metal restore | [Disaster-Recovery-Documentation.md](./Disaster-Recovery-Documentation.md) |
| **Enterprise Control Plane**| SuperAdmins / DevOps | Multi-tenant SaaS governance, 30-day quota guard & Data Doctor | [User-Guide-Enterprise-Control-Plane-And-SaaS-Management.md](./User-Guide-Enterprise-Control-Plane-And-SaaS-Management.md) |
| **Clinic & OPD Healthcare Suite**| Doctors / Receptionists | Patient OPD token queue, doctor consultation desk & digital prescriptions | [User-Guide-Clinic-Management-And-OPD.md](./User-Guide-Clinic-Management-And-OPD.md) |
| **System Maintenance Mode**| DevOps / Admins | Advance warning banner & non-dismissible lockout modal | [User-Guide-Maintenance-Mode-And-Lockout.md](./User-Guide-Maintenance-Mode-And-Lockout.md) |
| **Delivery Challan & Transport**| Logistics / Cashiers | Fleet vehicle/driver tracking, dispatch loading manifests & POS conversion | [User-Guide-Delivery-Challan-And-Transport-Logistics.md](./User-Guide-Delivery-Challan-And-Transport-Logistics.md) |
| **Multi-Tiered Storage Volume**| SysAdmins / DevOps | Partitioned root storage, enterprise tier, outlet sandboxing & .fambak archives | [User-Guide-Tiered-Storage-And-Backup-Architecture.md](./User-Guide-Tiered-Storage-And-Backup-Architecture.md) |
| **Windows EXE Backend Packaging**| DevOps / Devs | Node.js pkg binary compilation, obfuscation & standalone bundle | [Windows-EXE-Packaging-And-Deployment-Guide.md](./Windows-EXE-Packaging-And-Deployment-Guide.md) |
| **PostgreSQL Removal & Clean Reinstall**| SysAdmins / Support | Total PostgreSQL purge, registry wipe, and clean reinstallation | [PostgreSQL-Complete-Removal-Guide.md](./PostgreSQL-Complete-Removal-Guide.md) |

---

## 2. Store Operator & Cashier Guides (No Coding Required)

Step-by-step illustrated workflows written for store operators, cashiers, restaurant captains, and inventory managers.

### Authentication, Navigation & Fast Login
- **[Fast Staff Login & PIN Access User Guide](./User-Guide-Fast-Login-And-PIN-Access.md)**: Dropdown quick-login, 4-digit staff PIN, and rapid post-login preloading.
- **[Staff PIN Configuration & Mobile Login](./User-Guide-Staff-PIN-And-Quick-Login.md)**: Enabling quick login in User Management and setting personal staff PINs.
- **[System Navigation & Clean Menu Structure](./User-Guide-Navigation-And-Menu-Structure.md)**: Cleaned-up left sidebar, deduplicated Operations menu, and role-based permissions.

### Restaurant, Dining & Floor Management
- **[Captain Console & Floor Table Management User Guide](./User-Guide-Captain-Console-Table-Management.md)**: Multi-client separate table orders, assigning tables to waiters, and bulk Excel table import.
- **[Contactless QR Table Ordering User Guide](./User-Guide-QR-Table-Ordering.md)**: Printing table standees, tent cards, and managing incoming digital orders.
- **[Restaurant & Hospitality Operations Guide](./User-Guide-Restaurant-And-Hospitality.md)**: Visual floor plan, KDS kitchen screens, course management, and bill splitting.

### Retail POS, Procurement & Inventory
- **[POS Operations & Inventory Management Guide](./User-Guide-POS-Operations-And-Inventory.md)**: High-speed barcode scanning, holding carts, receipt printing, and transfers.
- **[Stock Taking, Modifiers & GRN Verification User Guide](./User-Guide-Stock-Taking-Modifiers-And-GRN-Verification.md)**: Cycle counts, extra cheese add-ons, dietary tags, and strictly manual GRN verification.
- **[Vendor Purchasing & Supplier Payments User Guide](./User-Guide-Vendor-Purchase-And-Payments.md)**: International vendors (optional state), opening balance COA sync, VAT rounding & custom payment methods.
- **[Manufacturing BOM & Product Assembly User Guide](./User-Guide-Manufacturing-BOM-And-Assembly.md)**: Bill of Materials recipes, raw material consumption, and batch packaging.

### Accounting, HRMS & Promotions
- **[Accounting & Financial Ledger User Guide](./User-Guide-Accounting-And-Financial-Ledger.md)**: Double-entry vouchers (JV, PV, RV, CV), bank reconciliation, and balance sheets.
- **[HRMS & Staff Payroll User Guide](./User-Guide-HRMS-And-Payroll.md)**: Employee profiles, daily attendance punch, overtime, shift setups, and monthly payslips.
- **[Promotions, Loyalty & Lucky Draw User Guide](./User-Guide-Promotions-Loyalty-And-LuckyDraw.md)**: Happy hour rules, bill-value promotions, loyalty point rules, and raffle campaigns.

### Invoicing, Tax & Workstations
- **[A5 Invoice & Template Designer User Guide](./User-Guide-A5-Invoice-And-Template-Designer.md)**: Half-page A5 invoice printing, thermal receipts, and header/footer customization.
- **[Auto-Tax Seeding & Regional Tax Integrity](./User-Guide-Auto-Tax-Seeding-And-Tax-Integrity.md)**: International tax setups (GST, VAT, Sales Tax) and safe tax group replacement.
- **[Dynamic Workstation Console Routing Guide](./User-Guide-Dynamic-Console-Routing.md)**: Directing orders to Captain, Retailer, and Rider consoles.

### AI, B2B Trade & Cloud
- **[Famalth Lynx AI Assistant User Guide](./User-Guide-Lynx-AI-Assistant.md)**: Natural language store insights, voice queries, and automatic PO draft creation.
- **[POS Sticky Notes & Shift Scratchpad](./User-Guide-Sticky-Notes.md)**: Color-coded shift checklists and pinned store reminders.
- **[B2B Marketplace & Vendor Portal User Guide](./User-Guide-B2B-Marketplace-And-Vendor.md)**: Supplier discovery, B2B wholesale orders, and catalog publishing.
- **[B2B Community Hub & Trade Chat User Guide](./User-Guide-B2B-Community-And-Chat.md)**: Direct trade messaging and group channels.
- **[1-Click Cloud Migration User Guide](./User-Guide-1Click-Cloud-Migration.md)**: 2-way offline-to-online and online-to-offline store cloning.
- **[Cloud Features & Server Config User Guide](./User-Guide-Cloud-Features-And-Server-Config.md)**: Configuring VPS and verifying cloud licenses.
- **[Security & Disaster Recovery User Guide](./User-Guide-Security-And-Data-Protection.md)**: Master PIN recovery and database backups.
- **[M-Pesa & Mobile Money Integration User Guide](./User-Guide-Mpesa-Mobile-Money.md)**: Safaricom Daraja STK push configuration and cashier mobile money checkout.
- **[Multi-Outlet & Warehouse Hierarchy User Guide](./User-Guide-Multi-Outlet-And-Warehouse-Hierarchy.md)**: Multi-branch store linking, central warehouse distribution, and storage locations.
- **[Reports & Business Intelligence User Guide](./User-Guide-Reports-And-Business-Intelligence.md)**: 26+ comprehensive financial, inventory, tax, and sales performance reports.
- **[Payment Gateways & Virtual Simulator User Guide](./User-Guide-Payment-Gateways-And-Virtual-Simulator.md)**: Configuring Razorpay, Stripe, Square, PayPal, M-Pesa, UPI QR & POS simulation.
- **[Plugin Dev Studio & Marketplace User Guide](./User-Guide-Plugin-Dev-Studio-And-Marketplace.md)**: Browsing marketplace plugins and authoring custom store automations in Dev Studio.
- **[Third-Party Orders & Outlet OTP User Guide](./User-Guide-Third-Party-Orders-And-Outlet-OTP.md)**: Tracking food delivery aggregators, commission deductions, and SMS/Email OTP onboarding.
- **[Operations Document Modifications User Guide](./User-Guide-Operations-Document-Modification-Workflows.md)**: Safely editing existing POs, GRNs, requisitions, and stock issues.
- **[QR Table Dining & Multi-Seat Portal User Guide](./User-Guide-QR-Table-Ordering.md)**: Contactless self-ordering, per-seat ordering (Seat 1..4), split-bill requests & waiter quick calls.
- **[Enterprise SaaS Control Plane & Fleet Management](./User-Guide-Enterprise-Control-Plane-And-SaaS-Management.md)**: Master tenant governance, 30-day quota guard, relationship managers & support tickets.
- **[Clinic Management, OPD Queue & Digital Prescriptions](./User-Guide-Clinic-Management-And-OPD.md)**: Doctor consultation desk, vitals recording, stock medicine prescribing & public appointment portal.
- **[System Maintenance Mode & Emergency Lockout](./User-Guide-Maintenance-Mode-And-Lockout.md)**: Non-dismissible lockout modal, advance maintenance notices & auto-resumption.
- **[Delivery Challan, Fleet Vehicles & Transport Logistics](./User-Guide-Delivery-Challan-And-Transport-Logistics.md)**: Issuing goods in transit challans, fleet vehicle/driver management, trip loading manifest & POS conversion.
- **[Multi-Tiered Storage & Enterprise Backup Architecture](./User-Guide-Tiered-Storage-And-Backup-Architecture.md)**: Partitioned root volume (storage/), dedicated enterprise tier, outlet sandboxing & .fambak/.posbak archives.
- **[Mobile Billing Suite & Universal Companion Apps](./User-Guide-Mobile-Billing-And-Companion-Apps.md)**: Handheld POS terminal, bottom sheets, waiter/rider companion apps & QR scan-to-connect.
- **[Statutory GST Compliance & ITR Filing Hub](./User-Guide-GST-Compliance-And-ITR-Filing.md)**: Generating GSTR-1, GSTR-3B, HSN summaries, government JSON export & ITR-4/5 schedules.
- **[Employee Self-Service Mobile Portal & HRMS](./User-Guide-Employee-Self-Service-And-Mobile-HRMS.md)**: Geofenced GPS attendance punches, shift tracking, leave approvals & payslip PDFs.
- **[Logistics Fleet Driver App & Doorstep Verification](./User-Guide-Logistics-Driver-App-And-Doorstep-Verification.md)**: Driver mobile portal, route manifest, live GPS beacon & customer OTP delivery.
- **[Model Context Protocol (MCP) & AI Gateway User Guide](./User-Guide-Model-Context-Protocol-And-AI-Gateway.md)**: Connecting ChatGPT, Claude Desktop, Google Gemini, and Cursor AI to query sales, inventory, and draft bills.
- **[Famalth Partner Program, Claims & Payouts](./User-Guide-Partner-Program-And-Payouts.md)**: Reseller onboarding, KYC, referral invites, client ownership claims, partner analytics, and bank payouts.
- **[Complete Store Operations FAQ](./User-Guide-FAQ.md)**: Universal troubleshooting manual.

---

## 3. Developer & Technical Architecture Guides

In-depth technical references featuring data models, state machines, Sequence Diagrams, and core system invariants.

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Cashier / Waiter
    participant Client as Flutter Client
    participant API as Node.js Gateway
    participant Cache as Redis Cache
    participant DB as PostgreSQL DB
    participant Printer as Hardware Thermal / A5

    Staff->>Client: PIN Login / Select User
    Client->>API: POST /api/auth/pin-login {outlet_id, username, pin}
    API->>DB: Query user by outlet & username
    DB-->>API: User record + hashed PIN
    API-->>Client: JWT Token + Permissions

    par Parallel Preloading
        Client->>API: GET /api/settings/taxes
        Client->>API: GET /api/payment-methods
        Client->>API: GET /api/inventory/categories
    end

    Staff->>Client: Place Order / Add Modifiers (Extra Cheese)
    Client->>API: POST /api/sales or /api/restaurant/kots
    API->>DB: Atomic Transaction: Commit Sale + Deduct Stock + COA Journal
    DB-->>API: Success
    API-->>Client: Bill / KOT Payload
    Client->>Printer: Render Vector PDF / ESC-POS Thermal
```

### Core Architecture Reference Documents:
- **[Master Feature & Documentation Coverage Matrix](./Feature-Coverage-Checklist.md)**: Comprehensive 100% audit of all 85+ screens and 38 backend routes.
- **[System Architecture Upgrades & Changelog (Sept-Nov 2026)](./System-Architecture-And-Changelog.md)**: Technical timeline of major refactors, cloud migrations, and optimizations.
- **[Bug Fixes & Resolutions Changelog (Month-Wise)](./Bug-Fixes-And-Resolutions-Changelog.md)**: Chronological month-by-month record of resolved bugs, concurrency fixes, and security patches.
- **[Master REST API Endpoint Reference](./Endpoint-Reference.md)**: Complete parameter, header, and response schema definitions for all backend endpoints.
- **[Fast Login & Preloading Architecture Guide](./Developer-Guide-Fast-Login-And-Preloading.md)**: Parallel cache warming, asynchronous startup, and benchmark optimizations.
- **[Staff PIN & Quick Login Architecture Guide](./Developer-Guide-Staff-PIN-And-Quick-Login.md)**: Multi-user PIN collision handling and outlet-scoped authentication.
- **[Captain Console & Table Management Architecture](./Developer-Guide-Captain-Console-Table-Management.md)**: Multi-client table session schemas, waiter bindings, and Excel parser algorithms.
- **[QR Table Ordering & Digital Dining Architecture](./Developer-Guide-QR-Table-Ordering.md)**: Vector QR geometry designer, public ordering gateway, and real-time KDS dispatch.
- **[Restaurant & Hospitality Technical Architecture](./Developer-Guide-Restaurant-Hospitality.md)**: Floor state machines, KOT item lifecycle, and bill merging algorithms.
- **[Navigation Hierarchy & Menu Deduplication Architecture](./Developer-Guide-Menu-Layout-And-Deduplication.md)**: Dynamic drawer filtering and route deduplication protocols.
- **[Vendor Lifecycle, Purchase Engine & COA Integration](./Developer-Guide-Vendor-Purchase-And-COA-Integration.md)**: Opening balance double-entry automation, VAT integer rounding, and payment method COA mappings.
- **[Stock Taking, Modifier Recipes & GRN Verification Architecture](./Developer-Guide-Stock-Taking-Modifiers-And-GRN-Verification.md)**: Variance audit journals, raw material deductions, and operator-only manual GRN doctrine.
- **[POS Engine, Inventory State Machine & BOM Manufacturing](./Developer-Guide-POS-Inventory-Manufacturing.md)**: Concurrency-safe stock ledger, barcode generation, and assembly production.
- **[Financial Accounting, COA & Double-Entry Ledger](./Developer-Guide-Accounting-Finance.md)**: Balanced voucher validation, amortized loan calculations, and real-time financial reporting.
- **[HRMS, Shift Scheduling & Payroll Processing Engine](./Developer-Guide-HRMS-Payroll.md)**: Biometric punch algorithms, shift rules, overtime tiers, and payslip calculation.
- **[AI Framework, Autonomous Background Agents & Lynx](./Developer-Guide-AI-Autonomous-Agents.md)**: Autonomous agent loops, tool declarations, and recommendation engines.
- **[Plugins, Workflows & WhatsApp Queue Architecture](./Developer-Guide-Plugins-Workflows-Automation.md)**: Event hooks, isolated VM sandbox runtimes, and WhatsApp queue worker with adaptive backoff.
- **[A5 Invoice Rendering Pipeline & Template Schema](./Developer-Guide-A5-Invoice-And-Template-Designer.md)**: JSON template schema, vector PDF generation, and thermal ESC/POS commands.
- **[Auto-Tax Seeding & Tax Integrity Engine](./Developer-Guide-Auto-Tax-Seeding-And-Tax-Integrity.md)**: Country-specific seeders and relational foreign key replacement guards.
- **[Dynamic Workstation Console Routing Architecture](./Developer-Guide-Dynamic-Console-Routing.md)**: Multi-workstation message routing and event dispatching.
- **[Developer Security, Anti-DDoS, Rate Limiting & Load Balancer Guide](./Developer-Security-Cache-LoadBalancer-Guide.md)**: Redis sliding-window limiters, token buckets, and cryptographic storage.
- **[M-Pesa Mobile Money Integration Architecture](./Developer-Guide-Mpesa-Mobile-Money.md)**: Safaricom Daraja STK push lifecycle, OAuth token caching, and webhook processing.
- **[Multi-Outlet Hierarchy & Scoping Architecture](./Developer-Guide-Multi-Outlet-Hierarchy.md)**: Multi-tenant database routing, warehouse tree hierarchy, and numbering settings.
- **[Reports, Analytics & BI Engine Architecture](./Developer-Guide-Reports-And-Analytics.md)**: SQL aggregations, Redis cache warming, and vector PDF rendering.
- **[Payment Gateways & Virtual Simulator Architecture](./Developer-Guide-Payment-Gateways-And-Virtual-Simulator.md)**: Multi-gateway credential store, secret masking & Flutter simulator.
- **[Plugin Dev Studio & Sandbox Architecture](./Developer-Guide-Plugin-Dev-Studio-And-Sandbox.md)**: In-app IDE, safe TypeScript runner, sandbox lifecycle hooks & marketplace publishing.
- **[Third-Party Orders & Outlet OTP Architecture](./Developer-Guide-Third-Party-Orders-And-Outlet-OTP.md)**: Delivery aggregator order normalization, commissions & OTP onboarding.
- **[Operations Document Modifications & Differential Ledger](./Developer-Guide-Operations-Document-Modification-Workflows.md)**: Differential stock adjustments, row locking & tax group recalculation.
- **[Enterprise SaaS Control Plane & Data Doctor](./Developer-Guide-Enterprise-Control-Plane-And-Data-Doctor.md)**: Master IAM, multi-tenant fleet governance, 30-day quota guard, sandboxed Data Doctor SQL runner, vector PDF invoicing & Inno Setup packaging.
- **[Clinic Management & Digital Prescription Architecture](./Developer-Guide-Clinic-Management-And-OPD.md)**: Appointment state machine, doctor desk vitals JSONB, direct pharmacy billing & vector prescription PDF.
- **[System Maintenance & Lockout Middleware Engine](./Developer-Guide-Maintenance-Mode-And-Lockout.md)**: Maintenance middleware, atomic JSON state storage, role-based bypass rules & Flutter interceptor.
- **[Delivery Challan, Fleet Vehicles & Transport Architecture](./Developer-Guide-Delivery-Challan-And-Transport-Logistics.md)**: Logistics schema, trip assignment manifest, doorstep OTP verification & POS sales conversion pipeline.
- **[Multi-Tiered Storage & Enterprise Backup Architecture](./Developer-Guide-Tiered-Storage-And-Backup-Architecture.md)**: Partitioned root volume (storage/), dedicated enterprise tier, outlet sandboxing, .fambak archive internals & quota services.
- **[Model Context Protocol (MCP) & AI Gateway Architecture](./Developer-Guide-Model-Context-Protocol-And-AI-Gateway.md)**: SSE & JSON-RPC transports, dynamic ChatGPT OpenAPI 3.0 spec, Gemini function calling, and RFC 6749/7636 OAuth 2.0 PKCE server.
- **[Tax Compliance, Employee Portal & Driver Fleet Architecture](./Developer-Guide-Tax-Compliance-And-Office-Portal.md)**: GSTR-1/3B engine, ITR statement mapping, Haversine GPS geofencing & driver OTP.
- **[Partner Program, Claims Consent & Payout Architecture](./Developer-Guide-Partner-Program-And-Claims.md)**: Fail-closed partner claim policy, cryptographic consent challenges, transactional transfers, and payout workflows.
- **[QR Table Dining & Multi-Seat Architecture](./Developer-Guide-QR-Table-Ordering.md)**: Split-bill session engine, seat-level tagging, combined vs per-seat totals, and standalone dining app (`main_dining.dart`).
- **[1-Click Relational Store Migration Architecture](./One-Click-Cloud-Migration-Guide.md)**: In-memory relational ID translation engine and sequence re-alignment.
- **[B2B Wholesale Marketplace & Community Chat Architecture](./B2B-Marketplace-And-Community-Guide.md)**: WebSocket chat protocols, vendor discovery, and direct PO translation.
- **[Lynx AI, Sticky Notes & Currency Engine Architecture](./Lynx-AI-StickyNotes-Currency-Tax-Guide.md)**: Natural language parser, draggable sticky notes model, and multi-currency exchange matrix.
- **[Backend Developer Guide](./Backend-Guide.md)**& **[Frontend Developer Guide](./Frontend-Guide.md)**: Codebase layout, styling conventions, and controller standards.

---

## 4. Web Application & Public Portals

- **Web Release Output**: `backend/public/`
- **Customer Self-Ordering Portal**: `http://<server-ip>:3000/#/dining?outlet_id=1&table_id=5`
- **Delivery Rider Portal**: `http://<server-ip>:3000/#/rider`
- **Retailer Operations Console**: `http://<server-ip>:3000/#/retailer`

---

## 5. Contributing & Community Standards

- **[Contributing Guidelines](../CONTRIBUTING.md)**: Git branching model, pull request guidelines, and TypeScript/Flutter formatting rules.
- **[Code of Conduct](../CODE_OF_CONDUCT.md)**: Community standards and participant expectations.
- **[Security Policy](../SECURITY.md)**: Responsible vulnerability disclosure process.

---

*Wiki Maintained by Famalth Technologies Engineering Team. Last Updated: November 2026.*
