package app.crate.player

import android.app.Application
import android.util.Log

class CrateApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Store.init(this)
        // Remember a crash so the next launch can offer to send it to Claude.
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            Store.saveProblem(Log.getStackTraceString(error))
            previous?.uncaughtException(thread, error)
        }
    }
}
