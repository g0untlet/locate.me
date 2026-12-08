//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.users.control;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Set;
import org.junit.jupiter.api.Test;
import net.gauntlet.locate.me.users.entity.UserRole;
import net.gauntlet.locate.me.users.entity.UserStatus;

class UserAccountsTest {

    final UserAccounts accounts = new UserAccounts();

    @Test
    void describesStatusAndRoleChanges() {
        assertThat(this.accounts.describeUpdate(UserStatus.ACTIVE, Set.of(UserRole.USER),
                UserStatus.DISABLED, Set.of(UserRole.USER)))
                .isEqualTo("status ACTIVE→DISABLED");
        assertThat(this.accounts.describeUpdate(UserStatus.ACTIVE, Set.of(UserRole.USER),
                UserStatus.ACTIVE, Set.of(UserRole.USER, UserRole.ADMIN)))
                .isEqualTo("roles USER→ADMIN,USER");
    }

    @Test
    void combinesBothChangesInAStableOrder() {
        assertThat(this.accounts.describeUpdate(UserStatus.ACTIVE, Set.of(UserRole.USER),
                UserStatus.DISABLED, Set.of(UserRole.ADMIN)))
                .isEqualTo("status ACTIVE→DISABLED; roles USER→ADMIN");
    }

    @Test
    void unchangedStatusAndRolesProduceNoNotification() {
        assertThat(this.accounts.describeUpdate(UserStatus.ACTIVE,
                Set.of(UserRole.ADMIN, UserRole.USER),
                UserStatus.ACTIVE, Set.of(UserRole.USER, UserRole.ADMIN)))
                .isNull();
    }
}
