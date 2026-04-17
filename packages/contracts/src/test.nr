use crate::ZKCard;

use aztec::{protocol::address::AztecAddress, test::helpers::test_environment::TestEnvironment};

global CARD_HASH: Field = 0xdeadbeef;
global EXPIRY_YEAR: u32 = 2028;
global EXPIRY_MONTH: u32 = 12;
global CREDIT_LIMIT: u64 = 500000;

unconstrained fn setup() -> (TestEnvironment, AztecAddress, AztecAddress, AztecAddress) {
    let mut env = TestEnvironment::new();

    let admin = env.create_light_account();
    let holder = env.create_light_account();

    let initializer = ZKCard::interface().constructor(admin);
    let contract_address = env.deploy("ZKCard").with_public_initializer(admin, initializer);

    (env, contract_address, admin, holder)
}

// The admin is treated as an authorized bank and can issue without a delay.
#[test]
unconstrained fn admin_can_issue_card() {
    let (env, contract_address, admin, holder) = setup();
    let zk_card = ZKCard::at(contract_address);

    env.call_private(
        admin,
        zk_card.issue_card(holder, CARD_HASH, EXPIRY_YEAR, EXPIRY_MONTH, CREDIT_LIMIT),
    );
}

#[test(should_fail_with = "caller is not an authorized bank")]
unconstrained fn unauthorized_caller_cannot_issue_card() {
    let (mut env, contract_address, _, holder) = setup();
    let imposter = env.create_light_account();
    let zk_card = ZKCard::at(contract_address);

    env.call_private(
        imposter,
        zk_card.issue_card(holder, CARD_HASH, EXPIRY_YEAR, EXPIRY_MONTH, CREDIT_LIMIT),
    );
}

#[test(should_fail_with = "caller is not the admin")]
unconstrained fn non_admin_cannot_authorize_bank() {
    let (mut env, contract_address, _, _) = setup();
    let bank = env.create_light_account();
    let imposter = env.create_light_account();

    env.call_public(imposter, ZKCard::at(contract_address).authorize_bank(bank));
}

#[test]
unconstrained fn authorized_bank_can_issue_after_delay() {
    let (mut env, contract_address, admin, holder) = setup();
    let bank = env.create_light_account();
    let zk_card = ZKCard::at(contract_address);

    env.call_public(admin, zk_card.authorize_bank(bank));

    // DelayedPublicMutable measures its delay in seconds. Advance past
    // BANK_AUTHORIZATION_DELAY so the new value is observable in a private call.
    let target_timestamp = env.last_block_timestamp() + ZKCard::BANK_AUTHORIZATION_DELAY + 1;
    env.mine_block_at(target_timestamp);

    assert_eq(env.view_public(zk_card.is_bank_authorized(bank)), true);

    env.call_private(
        bank,
        zk_card.issue_card(holder, CARD_HASH, EXPIRY_YEAR, EXPIRY_MONTH, CREDIT_LIMIT),
    );
}

#[test(should_fail_with = "caller is not an authorized bank")]
unconstrained fn revoked_bank_cannot_issue_after_delay() {
    let (mut env, contract_address, admin, holder) = setup();
    let bank = env.create_light_account();
    let zk_card = ZKCard::at(contract_address);

    env.call_public(admin, zk_card.authorize_bank(bank));
    let authorize_ts = env.last_block_timestamp() + ZKCard::BANK_AUTHORIZATION_DELAY + 1;
    env.mine_block_at(authorize_ts);

    env.call_public(admin, zk_card.revoke_bank(bank));
    let revoke_ts = env.last_block_timestamp() + ZKCard::BANK_AUTHORIZATION_DELAY + 1;
    env.mine_block_at(revoke_ts);

    assert_eq(env.view_public(zk_card.is_bank_authorized(bank)), false);

    env.call_private(
        bank,
        zk_card.issue_card(holder, CARD_HASH, EXPIRY_YEAR, EXPIRY_MONTH, CREDIT_LIMIT),
    );
}
