// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('./api', () => ({ apiFetch: vi.fn(() => Promise.resolve(null)) }))
import { apiFetch } from './api'
import { urlBase64ToUint8Array, restAlertStatus, scheduleRest, cancelRest } from './push'

function setPlatform({ ios = false, installed = false, permission = 'default', push = true } = {}) {
  Object.defineProperty(navigator, 'userAgent', { value: ios ? 'iPhone OS 18' : 'Chrome', configurable: true })
  window.matchMedia = () => ({ matches: installed })
  if (push) {
    window.PushManager = function PushManager() {}
    Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true })
    window.Notification = { permission }
  } else {
    delete window.PushManager
  }
}

describe('push helper', () => {
  beforeEach(() => {
    localStorage.clear()
    apiFetch.mockClear()
  })
  afterEach(() => {
    delete window.Notification
    delete window.PushManager
  })

  it('decodes the VAPID key the way PushManager wants it', () => {
    // "AQID" = bytes 1,2,3; url-safe alphabet + missing padding both handled
    expect([...urlBase64ToUint8Array('AQID')]).toEqual([1, 2, 3])
    expect([...urlBase64ToUint8Array('-_8')]).toEqual([251, 255])
  })

  it('tells an iPhone in Safari to install the app first', () => {
    setPlatform({ ios: true, installed: false })
    expect(restAlertStatus()).toBe('needs-install')
  })

  it('reports off / on / denied', () => {
    setPlatform({ ios: true, installed: true, permission: 'default' })
    expect(restAlertStatus()).toBe('off')
    window.Notification.permission = 'granted'
    expect(restAlertStatus()).toBe('off')          // permission alone isn't "on"
    localStorage.setItem('rest_alerts_on', '1')
    expect(restAlertStatus()).toBe('on')
    window.Notification.permission = 'denied'
    expect(restAlertStatus()).toBe('denied')
  })

  it('reports unsupported browsers', () => {
    setPlatform({ push: false })
    expect(restAlertStatus()).toBe('unsupported')
  })

  it('schedules and cancels only when switched on', async () => {
    setPlatform({ permission: 'granted' })
    await scheduleRest(90)
    await cancelRest()
    expect(apiFetch).not.toHaveBeenCalled()

    localStorage.setItem('rest_alerts_on', '1')
    await scheduleRest(89.6, { title: 'Rest over', body: 'Next set' })
    expect(apiFetch).toHaveBeenCalledWith('/api/push/rest', {
      method: 'POST', keepalive: true, body: JSON.stringify({ seconds: 90, title: 'Rest over', body: 'Next set' }),
    })
    await cancelRest()
    expect(apiFetch).toHaveBeenLastCalledWith('/api/push/rest', { method: 'DELETE', keepalive: true })
  })

  it('says so when the server has no device or refuses', async () => {
    setPlatform({ permission: 'granted' })
    localStorage.setItem('rest_alerts_on', '1')
    apiFetch.mockResolvedValueOnce({ scheduled: true })
    await expect(scheduleRest(60)).resolves.toBe(true)
    apiFetch.mockResolvedValueOnce({ scheduled: false })
    await expect(scheduleRest(60)).resolves.toBe(false)
  })

  it('never throws when the network is down', async () => {
    setPlatform({ permission: 'granted' })
    localStorage.setItem('rest_alerts_on', '1')
    apiFetch.mockRejectedValueOnce(new Error('offline'))
    await expect(scheduleRest(60)).resolves.toBe(false)
  })
})
