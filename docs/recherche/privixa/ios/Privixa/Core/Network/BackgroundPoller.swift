import BackgroundTasks
import Foundation

/// V1.0 audit V2 — background message-receive polling.
///
/// Push notifications are still the primary delivery channel : they wake
/// the OS and bubble up immediately. BackgroundPoller is the fallback
/// for the cases where push does NOT fire :
///   - the user disabled notifications for Privixa in iOS Settings
///   - APNS dropped the push (rare but non-zero)
///   - the device was in low-power / NRC mode
/// In those cases the messages still sit in the relay's `pending_messages`
/// queue. Without polling, the user only sees them on the next manual
/// open ; with polling, the OS surfaces a `BGAppRefreshTask` periodically,
/// we open the WS, drain, and close — same network surface as a manual
/// open, no additional metadata leakage.
///
/// Scheduling :
///   - Apple controls the actual cadence ; we ask for one refresh per
///     ~15 minutes minimum. The OS coalesces with other refresh tasks
///     and respects Low Power Mode and Background App Refresh OFF.
///   - When the user disables Background App Refresh for Privixa in
///     Settings, the task never fires — that's the user's call.
///
/// Budget :
///   - Apple grants ~30 s per BGAppRefreshTask. We cap ourselves at 25 s
///     and call setTaskCompleted(success:true) so the system credits us
///     for a clean exit and is more likely to schedule the next one.
@MainActor
enum BackgroundPoller {

    /// The identifier registered in the Info.plist (project.yml under
    /// BGTaskSchedulerPermittedIdentifiers). Must match exactly.
    static let taskIdentifier = "com.privixa.app.refresh"

    /// How far in the future we ask the OS to schedule the next refresh.
    /// 15 minutes is the minimum the BGTaskScheduler will accept ; Apple
    /// will batch it with other refresh tasks so the actual cadence is
    /// usually 1–3 hours unless the user opens the app often.
    private static let earliestBeginInterval: TimeInterval = 15 * 60

    /// Cap on our actual work inside one BGAppRefreshTask. 25 s leaves
    /// the OS a 5 s buffer to clean up before it would force-kill us at
    /// the 30 s wall clock.
    private static let executionBudget: TimeInterval = 25

    /// Register the BGTaskScheduler handler. Must be called once at app
    /// launch BEFORE applicationDidFinishLaunching returns — otherwise
    /// the OS rejects the task.
    static func register() {
        BGTaskScheduler.shared.register(
            forTaskWithIdentifier: taskIdentifier,
            using: nil
        ) { task in
            guard let refreshTask = task as? BGAppRefreshTask else {
                task.setTaskCompleted(success: false)
                return
            }
            Task { @MainActor in
                handle(refreshTask)
            }
        }
    }

    /// Ask the OS to schedule the next refresh window. Idempotent ; safe
    /// to call from didEnterBackground and from a completed task.
    static func schedule() {
        let req = BGAppRefreshTaskRequest(identifier: taskIdentifier)
        req.earliestBeginDate = Date(timeIntervalSinceNow: earliestBeginInterval)
        do {
            try BGTaskScheduler.shared.submit(req)
        } catch {
            // Common error : the user disabled "Background App Refresh"
            // for Privixa, or the system declined the request because
            // we're already scheduled. Both are recoverable / expected ;
            // log and move on.
            SecureLogger.net.info("[BGPoll] schedule failed (likely BG refresh OFF): \(error.localizedDescription, privacy: .public)")
        }
    }

    /// Handler invoked when the OS surfaces a refresh opportunity. We
    /// reconnect the WebSocket so MessageRouter can drain pending
    /// messages, then wait up to executionBudget before tearing down.
    private static func handle(_ task: BGAppRefreshTask) {
        // First : queue the NEXT refresh so we keep getting opportunities.
        // If we forget to re-schedule, this is a one-shot.
        schedule()

        let deadline = Date().addingTimeInterval(executionBudget)
        var completed = false

        task.expirationHandler = {
            // Apple wants us out. Close the WS so we don't leak a half-
            // open TCP, then mark the task done. We pass success=true
            // because we got SOME work done ; success=false would
            // penalise our future scheduling priority.
            WebSocketClient.shared.disconnect()
            if !completed {
                completed = true
                task.setTaskCompleted(success: true)
            }
        }

        // Open the WS. The router drains pending on connect via the
        // normal recv loop ; nothing extra to do here. We just need to
        // keep the run loop alive until either the budget expires or
        // the relay tells us "no more pending" via a deliver-complete
        // beat (which we don't emit today — so we just wait the budget).
        if WebSocketClient.shared.isConnected == false {
            WebSocketClient.shared.connect()
        }

        // Poll the budget on the main run loop. We tear down gracefully
        // a fraction of a second before the deadline so the OS does not
        // observe a hang.
        Task { @MainActor in
            while !completed && Date() < deadline {
                try? await Task.sleep(for: .milliseconds(500))
            }
            if !completed {
                WebSocketClient.shared.disconnect()
                completed = true
                task.setTaskCompleted(success: true)
            }
        }
    }
}
