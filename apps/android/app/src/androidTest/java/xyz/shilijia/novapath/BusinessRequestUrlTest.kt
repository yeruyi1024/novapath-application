package xyz.shilijia.novapath

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class BusinessRequestUrlTest {
    @Test fun mergesCommonFieldsPreservingBusinessQueryAndEscapes() {
        val url = "https://novapath-server.shilijia.xyz/api/activities?platform=darwin&cursor=a%2Bb%26c&id=1&id=2".toHttpUrl()
        val result = appendBusinessQuery(url, "u+1", "a&2")
        assertEquals(listOf("1", "2"), result.queryParameterValues("id"))
        assertEquals("darwin", result.queryParameter("platform"))
        assertEquals("a+b&c", result.queryParameter("cursor"))
        assertEquals("android", result.queryParameter("client_platform"))
        assertEquals(BuildConfig.VERSION_NAME, result.queryParameter("app_version"))
        assertEquals(BuildConfig.UMENG_CHANNEL, result.queryParameter("app_channel"))
        assertEquals("u+1", result.queryParameter("umid"))
        assertEquals("a&2", result.queryParameter("umoaid"))
        assertEquals(result, appendBusinessQuery(result, "u+1", "a&2"))
        val absent = appendBusinessQuery(result, null, "00000000-0000-0000-0000-000000000000")
        assertFalse("umid" in absent.queryParameterNames)
        assertFalse("umoaid" in absent.queryParameterNames)
    }

    @Test fun restrictsMetadataToBusinessOriginsAndPaths() {
        for (environment in AppEnvironment.entries) {
            val url = businessUrl(environment.apiBaseUrl, "/api/plans")
            assertEquals("android", url.toString().toHttpUrl().queryParameter("client_platform"))
        }
        for (raw in listOf("https://novapath-server.shilijia.xyz/api/auth/refresh",
            "https://novapath-server.shilijia.xyz:8443/api/plans", "http://novapath-server.shilijia.xyz/api/plans",
            "https://rlogs.youdao.com/rlog.php", "https://example.org/api/plans",
            "https://novapath-server.shilijia.xyz/static/image.png")) {
            val url = raw.toHttpUrl()
            assertEquals(url, businessUrl(url))
        }
    }

    @Test fun liveCatalogsThroughBothBusinessTransports() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("liveBusinessRead") == "true")
        runBlocking { ModelPricingService.load(AppConfiguration.capture()) }
        HttpPurchasePlanCatalog.load("zh-CN")
        val url = businessUrl(AppConfiguration.apiBaseUrl, "/api/plans").toString().toHttpUrl()
        android.util.Log.i("BusinessQueryTest", "umidPresent=${"umid" in url.queryParameterNames} " +
            "umoaidPresent=${"umoaid" in url.queryParameterNames}")
    }
}
