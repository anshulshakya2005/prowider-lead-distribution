import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { prowider } from '../src/infrastructure/container';
import { ensureSeededDatabase } from '../src/infrastructure/db/seedData';
import {
  AllocationRuleModel,
  LeadAssignmentModel,
  LeadModel,
  NotificationModel,
  PaymentEventModel,
  PaymentModel,
  ProviderModel,
} from '../src/infrastructure/db/models';

async function resetTestDatabase() {
  await ensureSeededDatabase(true);
  await Promise.all([
    LeadModel.deleteMany({}),
    LeadAssignmentModel.deleteMany({}),
    NotificationModel.deleteMany({}),
    PaymentModel.deleteMany({}),
    PaymentEventModel.deleteMany({}),
    ProviderModel.updateMany({}, { $set: { leadsReceivedCount: 0, monthlyQuota: 10, isActive: true, subscriptionStatus: 'ACTIVE' } }),
    AllocationRuleModel.updateMany({}, { $set: { rotationPointer: 0 } }),
  ]);
  prowider.ruleStore.invalidate();
}

async function run() {
  console.log('=== Prowider Full Integration Verification ===');
  await resetTestDatabase();

  // 1. Duplicate Enquiry Rule & Cross-Service Allowance
  console.log('[1/7] Testing duplicate enquiry rule...');
  const lead1 = await prowider.submitEnquiry({
    customerName: 'Aarav Test',
    mobileNumber: '9999999999',
    city: 'Mumbai',
    serviceCode: 'SERVICE_1',
    description: 'Need home renovation quotation.',
  });
  assert.equal(lead1.lead.status, 'ASSIGNED');
  assert.equal(lead1.lead.assignedProviderCodes.length, 3);
  assert.ok(lead1.lead.assignedProviderCodes.includes('P1'), 'P1 must receive every Service 1 lead');

  const lead2 = await prowider.submitEnquiry({
    customerName: 'Aarav Test',
    mobileNumber: '9999999999',
    city: 'Mumbai',
    serviceCode: 'SERVICE_2',
    description: 'Same mobile submitting for Service 2.',
  });
  assert.equal(lead2.lead.status, 'ASSIGNED');
  assert.ok(lead2.lead.assignedProviderCodes.includes('P5'), 'P5 must receive every Service 2 lead');

  await assert.rejects(
    () =>
      prowider.submitEnquiry({
        customerName: 'Aarav Duplicate',
        mobileNumber: '9999999999',
        city: 'Mumbai',
        serviceCode: 'SERVICE_1',
        description: 'Duplicate Service 1 must fail at DB level.',
      }),
    (err: unknown) => (err as { code?: string }).code === 'DUPLICATE_ENQUIRY'
  );
  console.log('  PASS: Duplicate (mobile, service) rejected; different service allowed.');

  // 2. Service 3 Mandatory Providers (P1 & P4) + Rotation
  console.log('[2/7] Testing Service 3 mandatory providers & persistent rotation...');
  const s3a = await prowider.submitEnquiry({
    customerName: 'S3 User A',
    mobileNumber: '9888888801',
    city: 'Pune',
    serviceCode: 'SERVICE_3',
    description: 'Service 3 test lead A.',
  });
  assert.equal(s3a.lead.status, 'ASSIGNED');
  assert.ok(s3a.lead.assignedProviderCodes.includes('P1'));
  assert.ok(s3a.lead.assignedProviderCodes.includes('P4'));
  assert.equal(s3a.lead.assignedProviderCodes.length, 3);

  const s3b = await prowider.submitEnquiry({
    customerName: 'S3 User B',
    mobileNumber: '9888888802',
    city: 'Pune',
    serviceCode: 'SERVICE_3',
    description: 'Service 3 test lead B.',
  });
  assert.ok(s3b.lead.assignedProviderCodes.includes('P1'));
  assert.ok(s3b.lead.assignedProviderCodes.includes('P4'));
  const rotatedA = s3a.lead.assignedProviderCodes.find((c) => c !== 'P1' && c !== 'P4');
  const rotatedB = s3b.lead.assignedProviderCodes.find((c) => c !== 'P1' && c !== 'P4');
  assert.notEqual(rotatedA, rotatedB, 'Round-robin must rotate fairly to the next pool provider');
  console.log(`  PASS: Service 3 rotated cleanly (${rotatedA} -> ${rotatedB}).`);

  // 3. Mandatory Provider Deactivation -> PENDING_ALLOCATION (Never silent fallback)
  console.log('[3/7] Testing mandatory provider deactivation...');
  await prowider.toggleProviderStatus('P5', false);
  const s2Pending = await prowider.submitEnquiry({
    customerName: 'Pending S2 User',
    mobileNumber: '9777777701',
    city: 'Delhi',
    serviceCode: 'SERVICE_2',
    description: 'Should remain pending because mandatory P5 is inactive.',
  });
  assert.equal(s2Pending.lead.status, 'PENDING_ALLOCATION');
  assert.equal(s2Pending.lead.assignedProviderCodes.length, 0);
  assert.ok(s2Pending.lead.pendingReason?.includes('Provider 5'));
  await prowider.toggleProviderStatus('P5', true);

  const retryPending = await prowider.retryPendingAllocations(s2Pending.lead.id);
  assert.equal(retryPending.assigned, 1);
  console.log('  PASS: Pending lead recorded with reason and recovered cleanly after reactivation.');

  // 4. Concurrent Same-Mobile Race Test (10 simultaneous identical requests)
  console.log('[4/7] Testing 10 simultaneous duplicate enquiries...');
  const dupRace = await Promise.allSettled(
    Array.from({ length: 10 }, (_, idx) =>
      prowider.submitEnquiry({
        customerName: `Race User ${idx}`,
        mobileNumber: '9666666666',
        city: 'Bengaluru',
        serviceCode: 'SERVICE_1',
        description: 'Concurrent duplicate submission test.',
      })
    )
  );
  const succeededDup = dupRace.filter((r) => r.status === 'fulfilled');
  const failedDup = dupRace.filter((r) => r.status === 'rejected');
  assert.equal(succeededDup.length, 1, 'Exactly ONE concurrent duplicate enquiry must succeed');
  assert.equal(failedDup.length, 9, 'Remaining 9 duplicate enquiries must fail');
  console.log('  PASS: 1 succeeded, 9 rejected atomically.');

  // 5. Concurrent 20-Lead Burst (verifying quota <= 10, no partial allocations, no duplicate assignments)
  console.log('[5/7] Testing 20 simultaneous distinct enquiries...');
  await resetTestDatabase();
  const burst20 = await Promise.allSettled(
    Array.from({ length: 20 }, (_, idx) =>
      prowider.submitEnquiry({
        customerName: `Load User ${idx + 1}`,
        mobileNumber: `95555000${String(idx).padStart(2, '0')}`,
        city: 'Hyderabad',
        serviceCode: idx % 2 === 0 ? 'SERVICE_1' : 'SERVICE_2',
        description: `Burst enquiry #${idx + 1} verifying ACID concurrency.`,
      })
    )
  );
  assert.equal(burst20.filter((r) => r.status === 'fulfilled').length, 20);

  const providersAfter = await ProviderModel.find().lean();
  for (const p of providersAfter) {
    assert.ok(
      p.leadsReceivedCount <= p.monthlyQuota,
      `Provider ${p.code} exceeded quota: ${p.leadsReceivedCount}/${p.monthlyQuota}`
    );
  }

  const allLeads = await LeadModel.find().lean();
  for (const l of allLeads) {
    const assignments = await LeadAssignmentModel.find({ leadId: l._id }).lean();
    if (l.status === 'ASSIGNED') {
      assert.equal(assignments.length, 3, `Assigned lead ${l._id} must have EXACTLY 3 assignments`);
      const uniqueProviders = new Set(assignments.map((a) => a.providerCode));
      assert.equal(uniqueProviders.size, 3, `Assigned lead ${l._id} must have 3 UNIQUE providers`);
    } else {
      assert.equal(assignments.length, 0, `Pending lead ${l._id} must have ZERO partial assignments`);
    }
  }
  console.log('  PASS: Zero quota overflows, zero partial allocations, zero duplicate assignments.');

  // 6. Email Notification Failure & Recovery (no duplicate assignments on retry)
  console.log('[6/7] Testing email notification failure & retry...');
  await resetTestDatabase();
  const failEmailLead = await prowider.submitEnquiry({
    customerName: 'Email Fail User',
    mobileNumber: '9444444444',
    city: 'Chennai',
    serviceCode: 'SERVICE_1',
    description: 'Email failure recovery verification.',
    simulateEmailFailure: true,
  });
  assert.equal(failEmailLead.lead.status, 'ASSIGNED');
  const failedNotifsBefore = await NotificationModel.countDocuments({ status: 'FAILED' });
  assert.equal(failedNotifsBefore, 3, 'All 3 failed emails should be persisted');
  const assignmentsBefore = await LeadAssignmentModel.countDocuments({ leadId: failEmailLead.lead.id });
  assert.equal(assignmentsBefore, 3);

  const retryNotif = await prowider.retryFailedNotifications();
  assert.equal(retryNotif.sent, 3);
  const assignmentsAfter = await LeadAssignmentModel.countDocuments({ leadId: failEmailLead.lead.id });
  assert.equal(assignmentsAfter, 3, 'Retrying notifications must NOT duplicate assignments');
  console.log('  PASS: Lead preserved, 3 failed notifications retried safely without duplicate assignments.');

  // 7. Payment Webhook Security, Failed Payment, & Duplicate Idempotency
  console.log('[7/7] Testing subscription & HMAC webhook security/idempotency...');
  // Exhaust P1 slightly so we can verify reset to 10 (leadsReceivedCount -> 0)
  const p1Before = await ProviderModel.findOne({ code: 'P1' }).lean();
  assert.equal(p1Before?.leadsReceivedCount, 1);

  // Create pending payment (must NOT reset quota!)
  const payment = await prowider.createSubscription({ providerCode: 'P1' });
  assert.equal(payment.status, 'PENDING');
  const p1AfterSub = await ProviderModel.findOne({ code: 'P1' }).lean();
  assert.equal(p1AfterSub?.leadsReceivedCount, 1, 'Creating subscription must NOT reset quota');

  // Invalid signature rejected with 401
  const badSigBody = JSON.stringify({
    eventId: `evt-bad-${randomUUID()}`,
    paymentRef: payment.paymentRef,
    providerCode: 'P1',
    status: 'SUCCEEDED',
  });
  const badSigRes = await prowider.processPaymentWebhook({
    rawBody: badSigBody,
    signatureHeader: '0'.repeat(64),
  });
  assert.equal(badSigRes.statusCode, 401);

  // Failed payment webhook records failure, does NOT reset quota
  const failedPayment = await prowider.createSubscription({ providerCode: 'P1' });
  const failBody = JSON.stringify({
    eventId: `evt-fail-${randomUUID()}`,
    paymentRef: failedPayment.paymentRef,
    providerCode: 'P1',
    eventType: 'payment.failed',
    status: 'FAILED',
  });
  const failSig = prowider.signatureVerifier.sign(failBody);
  const failRes = await prowider.processPaymentWebhook({
    rawBody: failBody,
    signatureHeader: failSig,
  });
  assert.equal(failRes.statusCode, 200);
  assert.equal(failRes.body.status, 'PAYMENT_FAILED_RECORDED');
  const p1AfterFail = await ProviderModel.findOne({ code: 'P1' }).lean();
  assert.equal(p1AfterFail?.leadsReceivedCount, 1, 'Failed payment must NOT reset quota');

  // Valid success webhook resets quota to 10 (leadsReceivedCount = 0)
  const okEventId = `evt-ok-${randomUUID()}`;
  const okBody = JSON.stringify({
    eventId: okEventId,
    paymentRef: payment.paymentRef,
    providerCode: 'P1',
    eventType: 'payment.succeeded',
    status: 'SUCCEEDED',
  });
  const okSig = prowider.signatureVerifier.sign(okBody);
  const okRes = await prowider.processPaymentWebhook({
    rawBody: okBody,
    signatureHeader: okSig,
  });
  assert.equal(okRes.statusCode, 200);
  const p1AfterOk = await ProviderModel.findOne({ code: 'P1' }).lean();
  assert.equal(p1AfterOk?.leadsReceivedCount, 0, 'Valid webhook must reset quota to 10');

  // Simulate P1 receiving a lead, then REPLAY exact same webhook eventId -> must return 409 and NOT reset!
  await prowider.submitEnquiry({
    customerName: 'Post Reset Lead',
    mobileNumber: '9333333333',
    city: 'Kolkata',
    serviceCode: 'SERVICE_1',
    description: 'Verifies duplicate webhook replay does not reset quota again.',
  });
  const dupRes = await prowider.processPaymentWebhook({
    rawBody: okBody,
    signatureHeader: okSig,
  });
  assert.equal(dupRes.statusCode, 409);
  const p1AfterDup = await ProviderModel.findOne({ code: 'P1' }).lean();
  assert.equal(p1AfterDup?.leadsReceivedCount, 1, 'Duplicate webhook must NOT reset quota again');
  console.log('  PASS: Invalid sig (401), failed payment, valid reset, and duplicate replay (409) verified.');

  // Leave clean seeded state ready for manual browser testing
  await resetTestDatabase();
  console.log('\nALL 7 INTEGRATION TEST SUITES PASSED! Database reset to clean seeded state.');
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error('\nINTEGRATION TEST FAILED:', err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
