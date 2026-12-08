//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
/**
 * Operator notifications for account lifecycle events.
 *
 * <p>The component observes the asynchronous account events published by the
 * users business component and forwards them to a self-hosted Gotify server.
 * It owns no persistent state and exposes no REST boundary; enabling it is an
 * operational decision ({@code notification.gotify.*}), and every failure is
 * logged without ever affecting the authentication flow.
 */
package net.gauntlet.locate.me.notifications;
